"""Small integer model shared by the timetable planner and its solution checker.

Production uses OR-Tools CP-SAT. No school data or database credentials are
required; the caller supplies an approved snapshot.
"""
from collections import defaultdict
from dataclasses import dataclass, field
from threading import Timer


@dataclass
class Model:
    names: list[str] = field(default_factory=list)
    lower: list[int] = field(default_factory=list)
    upper: list[int] = field(default_factory=list)
    costs: list[int] = field(default_factory=list)
    rows: list[tuple[dict[int, int], int | None, int | None, str]] = field(default_factory=list)
    _row_keys: set = field(default_factory=set, repr=False)
    last_solve_stats: dict = field(default_factory=dict, init=False, repr=False)

    def var(self, name, lo=0, hi=1, cost=0):
        i = len(self.names)
        self.names.append(name)
        self.lower.append(lo)
        self.upper.append(hi)
        self.costs.append(cost)
        return i

    def add(self, terms, lo=None, hi=None, label="constraint"):
        row = defaultdict(int)
        for i, coefficient in terms:
            row[i] += coefficient
        row = {i: c for i, c in row.items() if c}
        # Remove mathematically redundant bounds and duplicate constraints, including
        # identical academic coverage for boys/girls sharing a whole-class lesson.
        minimum = sum(c * (self.lower[i] if c > 0 else self.upper[i]) for i, c in row.items())
        maximum = sum(c * (self.upper[i] if c > 0 else self.lower[i]) for i, c in row.items())
        if lo is not None and lo <= minimum:
            lo = None
        if hi is not None and hi >= maximum:
            hi = None
        if lo is None and hi is None:
            return
        key = (frozenset(row.items()), lo, hi)
        if key not in self._row_keys:
            self._row_keys.add(key)
            self.rows.append((row, lo, hi, label))

    def count(self, variables, lo=None, hi=None, label="count"):
        self.add(((i, 1) for i in variables), lo, hi, label)

    def check(self, values):
        """Check an integer solution without trusting the backend's status."""
        if len(values) != len(self.names):
            return ["Wrong solution length"]
        errors = [
            self.names[i] for i, value in enumerate(values)
            if int(value) != value or not self.lower[i] <= value <= self.upper[i]
        ]
        for terms, lo, hi, label in self.rows:
            total = sum(values[i] * coefficient for i, coefficient in terms.items())
            if (lo is not None and total < lo) or (hi is not None and total > hi):
                errors.append(label)
        return errors

    def solve(self, seconds=30, *, feasibility_only=False, hints=None, fixed=None, improvement_seconds=None):
        """Solve the same integer model with optional search hints/fixed pilot choices.

        Fixed choices are used only during a provisional phase. The caller must
        not interpret the restricted optimum as a global optimum.
        """
        from ortools.sat.python import cp_model
        model = cp_model.CpModel()
        variables = [model.new_bool_var(name) if (lo,hi)==(0,1) else model.new_int_var(lo, hi, name)
                     for name, lo, hi in zip(self.names, self.lower, self.upper)]
        is_bool = [lo==0 and hi==1 for lo,hi in zip(self.lower,self.upper)]
        for terms, lo, hi, _ in self.rows:
            # Native Boolean cardinality/implication constraints avoid compiling
            # thousands of generic linear rows. Keep the generic row checker.
            if terms and all(is_bool[i] and c==1 for i,c in terms.items()) and hi==1:
                if lo==1:
                    model.add_exactly_one([variables[i] for i in terms])
                    continue
                if lo is None or lo==0:
                    model.add_at_most_one([variables[i] for i in terms])
                    continue
            if hi==0 and lo is None and len(terms)==2 and set(terms.values())=={-1,1} and all(is_bool[i] for i in terms):
                positive=next(i for i,c in terms.items() if c==1)
                negative=next(i for i,c in terms.items() if c==-1)
                model.add_implication(variables[positive],variables[negative])
                continue
            expr = sum(variables[i] * c for i, c in terms.items())
            if lo is not None and hi is not None:
                model.add_linear_constraint(expr, lo, hi)
            elif lo is not None:
                model.add(expr >= lo)
            elif hi is not None:
                model.add(expr <= hi)
        for i,value in (fixed or {}).items():
            model.add(variables[i]==value)
        for i,value in (hints or {}).items():
            model.add_hint(variables[i],value)
        priced=[(v,c) for v,c in zip(variables,self.costs) if c]
        if not feasibility_only:
            model.minimize(sum(v*c for v,c in priced))
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = seconds
        solver.parameters.num_search_workers = 4
        if feasibility_only:
            solver.parameters.stop_after_first_solution = True
        class FirstSolution(cp_model.CpSolverSolutionCallback):
            def __init__(self):
                super().__init__()
                self.first_seconds = None
                self.first_objective = None
                self.timer = None

            def on_solution_callback(self):
                if self.first_seconds is None:
                    self.first_seconds = self.wall_time
                    self.first_objective = sum(self.value(v)*c for v,c in priced) if feasibility_only else self.objective_value
                    if improvement_seconds is not None:
                        self.timer = Timer(improvement_seconds, solver.stop_search)
                        self.timer.daemon = True
                        self.timer.start()

        observer = FirstSolution()
        try:
            status = solver.solve(model, observer)
        finally:
            if observer.timer is not None:
                observer.timer.cancel()
                observer.timer.join()
        name = solver.status_name(status)
        feasible=status in (cp_model.OPTIMAL,cp_model.FEASIBLE)
        if feasible and (feasibility_only or fixed):
            name="FEASIBLE"
        self.last_solve_stats = {
            "cp_sat_seconds": round(solver.wall_time,3),
            "first_feasible_seconds": round(observer.first_seconds,3) if observer.first_seconds is not None else None,
            "first_objective":observer.first_objective,
            "final_objective":sum(solver.value(v)*c for v,c in priced) if feasible else None,
            "best_objective_bound":None if feasibility_only or fixed else solver.best_objective_bound,
        }
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return name, None
        values = [solver.value(v) for v in variables]
        errors = self.check(values)
        if errors:
            raise RuntimeError("Solver produced invalid schedule: " + ", ".join(errors[:10]))
        return name, values
