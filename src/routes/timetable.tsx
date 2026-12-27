import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { classesQuery, teachersQuery, subjectsQuery, slotsQuery, academicYearsQuery, publishedScheduleQuery } from "@/lib/queries";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMemo, useState } from "react";
import { ScheduleReport, ScheduleDownload } from "@/components/ScheduleReport";
import { DAYS, PERIODS_PER_DAY } from "@/lib/generator";

export const Route = createFileRoute("/timetable")({
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(classesQuery);
    context.queryClient.ensureQueryData(teachersQuery);
    context.queryClient.ensureQueryData(subjectsQuery);
    context.queryClient.ensureQueryData(academicYearsQuery);
  },
  component: TimetablePage,
});

const subjColor = [
  "bg-blue-100 text-blue-900", "bg-emerald-100 text-emerald-900",
  "bg-purple-100 text-purple-900", "bg-amber-100 text-amber-900",
  "bg-rose-100 text-rose-900", "bg-cyan-100 text-cyan-900",
  "bg-indigo-100 text-indigo-900", "bg-lime-100 text-lime-900",
  "bg-fuchsia-100 text-fuchsia-900", "bg-orange-100 text-orange-900",
];
const colorFor = (id: string | null) => {
  if (!id) return "bg-muted text-muted-foreground";
  let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return subjColor[h % subjColor.length];
};

function TimetablePage() {
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const { data: years } = useSuspenseQuery(academicYearsQuery);
  const activeYear = years.find((y) => y.is_active) ?? years[0];
  const { data: slots = [] } = useQuery(slotsQuery(activeYear?.id ?? null));
  const published = useQuery(publishedScheduleQuery(activeYear?.id ?? null));

  const subjById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const teacherById = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const [classId, setClassId] = useState(classes[0]?.id ?? "");
  const [teacherId, setTeacherId] = useState(teachers[0]?.id ?? "");
  const [day, setDay] = useState<string>(DAYS[0]);
  const [showRegular,setShowRegular]=useState(true);

  if (activeYear && published.isPending) return <div className="p-8">Loading published schedule…</div>;
  if (published.isError) return <div className="p-8 text-destructive">Published schedule could not be loaded. Retry after checking the connection and migration.</div>;
  if (published.data) {
    const v = showRegular&&published.data.routine?published.data.routine:published.data;
    return <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-4">
      <div className="flex flex-wrap justify-between gap-3 items-center"><div><h1 className="text-3xl font-semibold tracking-tight">Published timetable</h1>
        <p className="text-muted-foreground">{v.result.schedule_kind==="routine"?"Recurring Monday–Saturday":v.horizon_start+" – "+v.horizon_end} · {activeYear?.year_label}</p></div>
        <ScheduleDownload result={v.result} start={v.horizon_start} end={v.horizon_end} status="published" yearLabel={activeYear?.year_label}/></div>
      {published.data.routine&&<div className="flex gap-2 text-sm"><button className={"border rounded px-3 py-2 "+(showRegular?"bg-primary text-primary-foreground":"")} onClick={()=>setShowRegular(true)}>Regular timetable</button><button className={"border rounded px-3 py-2 "+(!showRegular?"bg-primary text-primary-foreground":"")} onClick={()=>setShowRegular(false)}>Latest week & substitutions</button></div>}
      <ScheduleReport key={v.id} result={v.result}/>
    </div>;
  }
  if (!activeYear || slots.length === 0) {
    return (
      <div className="p-8 max-w-3xl mx-auto">
        <h1 className="text-3xl font-semibold tracking-tight mb-2">View Timetable</h1>
        <Card className="p-8 text-center text-muted-foreground">
          No timetable yet. Run the generator first.
        </Card>
      </div>
    );
  }

  const findMain = (cid: string, d: string, p: number) =>
    slots.find((s) => s.class_id === cid && s.day === d && s.period_number === p && s.slot_type === "main");
  const findTeacher = (tid: string, d: string, p: number) =>
    slots.find((s) => s.teacher_id === tid && s.day === d && s.period_number === p && s.slot_type === "main");

  const periods = Array.from({ length: PERIODS_PER_DAY }, (_, i) => i + 1);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-6 flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Timetable</h1>
          <p className="text-muted-foreground mt-1">Legacy recurring timetable · Year: {activeYear.year_label}</p>
        </div>
      </header>

      <Tabs defaultValue="class">
        <TabsList>
          <TabsTrigger value="class">Class-wise</TabsTrigger>
          <TabsTrigger value="teacher">Teacher-wise</TabsTrigger>
          <TabsTrigger value="day">Day-wise</TabsTrigger>
          <TabsTrigger value="remedial">Remedial</TabsTrigger>
          <TabsTrigger value="evening">Evening Study</TabsTrigger>
        </TabsList>

        <TabsContent value="class">
          <Card className="p-4 space-y-4">
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                {classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <table className="w-full text-xs border">
              <thead><tr className="bg-muted">
                <th className="border p-2">Day</th>
                {periods.map((p) => <th key={p} className="border p-2">P{p}</th>)}
              </tr></thead>
              <tbody>
                {DAYS.map((d) => (
                  <tr key={d}>
                    <td className="border p-2 font-medium">{d}</td>
                    {periods.map((p) => {
                      const s = findMain(classId, d, p);
                      const subj = s?.subject_id ? subjById.get(s.subject_id) : null;
                      const t = s?.teacher_id ? teacherById.get(s.teacher_id) : null;
                      return (
                        <td key={p} className={`border p-2 ${colorFor(s?.subject_id ?? null)}`}>
                          <div className="font-medium">{subj?.name ?? "-"}</div>
                          <div className="opacity-70">{t?.code ?? ""}</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="teacher">
          <Card className="p-4 space-y-4">
            <Select value={teacherId} onValueChange={setTeacherId}>
              <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
              <SelectContent>
                {teachers.map((t) => <SelectItem key={t.id} value={t.id}>{t.code} — {t.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
            <table className="w-full text-xs border">
              <thead><tr className="bg-muted">
                <th className="border p-2">Day</th>
                {periods.map((p) => <th key={p} className="border p-2">P{p}</th>)}
              </tr></thead>
              <tbody>
                {DAYS.map((d) => (
                  <tr key={d}>
                    <td className="border p-2 font-medium">{d}</td>
                    {periods.map((p) => {
                      const s = findTeacher(teacherId, d, p);
                      const c = s?.class_id ? classById.get(s.class_id) : null;
                      const subj = s?.subject_id ? subjById.get(s.subject_id) : null;
                      return (
                        <td key={p} className={`border p-2 ${colorFor(s?.subject_id ?? null)}`}>
                          <div className="font-medium">{c?.name ?? "-"}</div>
                          <div className="opacity-70">{subj?.name ?? ""}</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="day">
          <Card className="p-4 space-y-4">
            <Select value={day} onValueChange={setDay}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                {DAYS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border">
                <thead><tr className="bg-muted">
                  <th className="border p-2">Class</th>
                  {periods.map((p) => <th key={p} className="border p-2">P{p}</th>)}
                </tr></thead>
                <tbody>
                  {classes.map((c) => (
                    <tr key={c.id}>
                      <td className="border p-2 font-medium">{c.name}</td>
                      {periods.map((p) => {
                        const s = findMain(c.id, day, p);
                        const subj = s?.subject_id ? subjById.get(s.subject_id) : null;
                        const t = s?.teacher_id ? teacherById.get(s.teacher_id) : null;
                        return (
                          <td key={p} className={`border p-2 ${colorFor(s?.subject_id ?? null)}`}>
                            <div className="font-medium">{subj?.name ?? "-"}</div>
                            <div className="opacity-70">{t?.code ?? ""}</div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="remedial">
          <Card className="p-4">
            <table className="w-full text-sm border">
              <thead><tr className="bg-muted"><th className="border p-2">Day</th><th className="border p-2">Teacher</th><th className="border p-2">Subject</th></tr></thead>
              <tbody>
                {slots.filter((s) => s.slot_type === "remedial").map((s) => {
                  const t = s.teacher_id ? teacherById.get(s.teacher_id) : null;
                  return (
                    <tr key={s.id}>
                      <td className="border p-2">{s.day}</td>
                      <td className="border p-2">{t?.full_name} ({t?.code})</td>
                      <td className="border p-2">{t?.subject}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="evening">
          <Card className="p-4">
            <table className="w-full text-sm border">
              <thead><tr className="bg-muted"><th className="border p-2">Day</th><th className="border p-2">Class</th><th className="border p-2">Supervisor</th></tr></thead>
              <tbody>
                {slots.filter((s) => s.slot_type === "evening").map((s) => {
                  const t = s.teacher_id ? teacherById.get(s.teacher_id) : null;
                  const c = s.class_id ? classById.get(s.class_id) : null;
                  return (
                    <tr key={s.id}>
                      <td className="border p-2">{s.day}</td>
                      <td className="border p-2">{c?.name}</td>
                      <td className="border p-2">{t?.full_name} ({t?.code})</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

