"""Small integer model shared by the timetable planner and its solution checker.

Production uses OR-Tools CP-SAT. No school data or database credentials are
required; the caller supplies an approved snapshot.
"""
from collections import defaultdict
from dataclasses import dataclass, field


@dataclass
class Model:
    names: list[str] = field(default_factory=list)
    lower: list[int] = field(default_factory=list)
    upper: list[int] = field(default_factory=list)
    costs: list[int] = field(default_factory=list)
    rows: list[tuple[dict[int, int], int | None, int | None, str]] = field(default_factory=list)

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
        self.rows.append(({i: c for i, c in row.items() if c}, lo, hi, label))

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

    def solve(self, seconds=30):
        from ortools.sat.python import cp_model
        model = cp_model.CpModel()
        variables = [model.new_int_var(lo, hi, name)
                     for name, lo, hi in zip(self.names, self.lower, self.upper)]
        for terms, lo, hi, _ in self.rows:
            expr = sum(variables[i] * c for i, c in terms.items())
            if lo is not None:
                model.add(expr >= lo)
            if hi is not None:
                model.add(expr <= hi)
        model.minimize(sum(v * c for v, c in zip(variables, self.costs) if c))
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = seconds
        solver.parameters.num_search_workers = 4
        status = solver.solve(model)
        name = solver.status_name(status)
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return name, None
        values = [solver.value(v) for v in variables]
        errors = self.check(values)
        if errors:
            raise RuntimeError("Solver produced invalid schedule: " + ", ".join(errors[:10]))
        return name, values
