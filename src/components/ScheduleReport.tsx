import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { clock, kindLabels, type Assignment, type Kind, type SolveResult } from "@/lib/schedule-plan";
import { Download } from "lucide-react";
import { downloadBlob } from "@/lib/exporter";
import { toast } from "sonner";

type Filter = "all" | Kind | "weekly_off";
const kinds: Filter[] = ["all", "class", "remedial", "evening", "mod", "holiday_duty", "weekly_off"];
const label = (kind: Filter) => kind === "all" ? "All activities" : kind === "weekly_off" ? "Weekly off" : kindLabels[kind];

export function ScheduleReport({ result, onLock, onLockOff }: { result: SolveResult; onLock?: (a: Assignment) => void; onLockOff?: (a: SolveResult["weekly_off"][number]) => void }) {
  const [kind, setKind] = useState<Filter>("all");
  const [teacher, setTeacher] = useState("");
  const [date, setDate] = useState("");
  const [group, setGroup] = useState("");
  const labels = result.teacher_labels ?? {};
  const groups = result.group_labels ?? {};
  const subjects = result.subject_labels ?? {};
  const allDays = [...new Set([...result.assignments.map(a => a.date), ...result.weekly_off.map(o => o.date)])].sort();
  const filtered = useMemo(() => result.assignments.filter(a =>
    (kind === "all" || a.kind === kind) && (!teacher || a.teacher === teacher) &&
    (!date || a.date === date) && (!group || a.groups.includes(group))), [result, kind, teacher, date, group]);
  const off = result.weekly_off.filter(a => (!teacher || a.teacher === teacher) && (!date || a.date === date));
  const [limit, setLimit] = useState(100);
  const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm max-w-full";

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      {kinds.map(k => <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => { setKind(k); setLimit(100); }}>{label(k)}</Button>)}
    </div>
    <div className="flex flex-wrap gap-3">
      <label className="text-xs space-y-1">Date
        <select className={selectClass + " block"} value={date} onChange={e => setDate(e.target.value)}>
          <option value="">All dates</option>{allDays.map(d => <option key={d}>{d}</option>)}
        </select>
      </label>
      <label className="text-xs space-y-1">Teacher
        <select className={selectClass + " block"} value={teacher} onChange={e => setTeacher(e.target.value)}>
          <option value="">All teachers</option>{Object.entries(labels).sort((a,b) => a[1].localeCompare(b[1])).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label className="text-xs space-y-1">Student group
        <select className={selectClass + " block"} value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">All groups</option>{Object.entries(groups).sort((a,b) => a[1].localeCompare(b[1])).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
    {kind !== "weekly_off" && <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm text-left">
        <thead className="bg-muted text-xs"><tr>{["Date","Time","Activity","Class / group","Subject","Teacher", ...(onLock ? ["Edit"] : [])].map(h => <th key={h} className="p-3">{h}</th>)}</tr></thead>
        <tbody>
          {filtered.slice(0, limit).map((a, i) => <tr key={a.activity+":"+a.date+":"+a.start+":"+a.teacher+":"+i} className="border-t">
            <td className="p-3 whitespace-nowrap">{a.date}</td>
            <td className="p-3 whitespace-nowrap">{a.kind === "mod" ? "Daily duty" : clock(a.start)+"–"+clock(a.end)}</td>
            <td className="p-3">{result.activity_labels?.[a.activity] ?? (a.kind === "holiday_duty" ? a.activity.replace("holiday:", "") : kindLabels[a.kind])}</td>
            <td className="p-3">{a.groups.map(g => groups[g] ?? g).join(", ") || "—"}</td>
            <td className="p-3">{a.subject ? subjects[a.subject] ?? a.subject : a.mode === "supervise" && a.kind === "remedial" ? "Supervised study" : "—"}</td>
            <td className="p-3">{labels[a.teacher] ?? a.teacher}</td>
            {onLock && <td className="p-3"><Button size="sm" variant="outline" onClick={() => onLock(a)}>Lock</Button></td>}
          </tr>)}
          {!filtered.length && <tr><td className="p-6 text-muted-foreground text-center" colSpan={onLock ? 7 : 6}>No matching assignments</td></tr>}
        </tbody>
      </table>
      {filtered.length > limit && <div className="p-3"><Button variant="outline" onClick={() => setLimit(n => n+100)}>Show more ({filtered.length-limit})</Button></div>}
    </Card>}
    {(kind === "weekly_off" || kind === "all") && <Card className="overflow-x-auto p-4">
      <h3 className="font-semibold mb-2">Compensatory weekly off</h3>
      <table className="w-full text-sm text-left"><thead><tr>{["Teacher","Holiday duty date","Weekly off",...(onLockOff?["Edit"]:[])].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{off.map((a,i) => <tr key={i} className="border-t"><td className="p-2">{labels[a.teacher] ?? a.teacher}</td><td className="p-2">{a.duty_date}</td><td className="p-2">{a.date}</td>{onLockOff&&<td className="p-2"><Button size="sm" variant="outline" onClick={()=>onLockOff(a)}>Lock off</Button></td>}</tr>)}
          {!off.length && <tr><td colSpan={onLockOff?4:3} className="p-3 text-muted-foreground">No matching weekly offs</td></tr>}</tbody>
      </table>
    </Card>}
  </div>;
}

export function ScheduleWorkload({ result }: { result: SolveResult }) {
  const labels = result.teacher_labels ?? {};
  const ids = [...new Set([...Object.keys(labels), ...Object.keys(result.workload ?? {})])].sort((a,b) => (labels[a] ?? a).localeCompare(labels[b] ?? b));
  return <Card className="overflow-x-auto">
    <table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{["Teacher","Class periods","Remedial","Evening","MOD","Holiday duty","Weekly off"].map(h => <th key={h} className="p-3">{h}</th>)}</tr></thead>
      <tbody>{ids.map(id => { const w = result.workload?.[id] ?? {};
        return <tr key={id} className="border-t"><td className="p-3">{labels[id] ?? id}</td>
          {(["class","remedial","evening","mod","holiday_duty","weekly_off"] as const).map(k => <td key={k} className="p-3 tabular-nums">{w[k] ?? 0}</td>)}</tr>;
      })}</tbody></table>
  </Card>;
}

export function ScheduleDownload({ result, start, end }: { result: SolveResult; start: string; end: string }) {
  const [busy,setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      const teacher = (id: string) => result.teacher_labels?.[id] ?? id;
      const subject = (id: string | null) => id ? result.subject_labels?.[id] ?? id : "";
      const rows = (a: Assignment) => [a.date, a.kind === "mod" ? "Daily duty" : clock(a.start), a.kind === "mod" ? "" : clock(a.end),
        result.activity_labels?.[a.activity] ?? (a.kind === "holiday_duty" ? a.activity.replace("holiday:", "") : kindLabels[a.kind]), a.groups.map(g => result.group_labels?.[g] ?? g).join(", "), subject(a.subject), teacher(a.teacher)];
      function sheet(name: string, headers: string[], data: (string | number)[][]) {
        const ws = workbook.addWorksheet(name);
        ws.addRow(headers);
        ws.addRows(data);
        ws.views = [{ state:"frozen", ySplit:1 }];
        ws.getRow(1).font = { bold: true };
        headers.forEach((_,i) => { ws.getColumn(i+1).width = i === 4 || i === 6 ? 36 : 20; });
      }
      const headers = ["Date","Start","End","Activity","Student groups","Subject","Teacher"];
      for (const k of ["class","remedial","evening","mod","holiday_duty"] as const) {
        sheet(kindLabels[k], headers, result.assignments.filter(a => a.kind===k).map(rows));
      }
      sheet("Teacher timetable", headers, [...result.assignments].sort((a,b) => teacher(a.teacher).localeCompare(teacher(b.teacher)) || a.date.localeCompare(b.date) || a.start-b.start).map(rows));
      sheet("Day-wise", headers, result.assignments.map(rows));
      sheet("Weekly off", ["Teacher","Holiday duty date","Weekly off"], result.weekly_off.map(a => [teacher(a.teacher),a.duty_date,a.date]));
      sheet("Workload",["Teacher","Class periods","Remedial","Evening","MOD","Holiday duty","Weekly off"],
        [...new Set([...Object.keys(result.teacher_labels ?? {}),...Object.keys(result.workload ?? {})])].map(id => [teacher(id),...(["class","remedial","evening","mod","holiday_duty","weekly_off"] as const).map(k => result.workload?.[id]?.[k] ?? 0)]));
      const bytes = await workbook.xlsx.writeBuffer();
      downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `JNV-Schedule-${start}-${end}.xlsx`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Export failed"); }
    finally { setBusy(false); }
  }
  return <Button disabled={busy} onClick={download}><Download className="h-4 w-4 mr-1"/>{busy ? "Preparing workbook…" : "Download Excel"}</Button>;
}
