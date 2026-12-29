import { SchoolDataManagement } from "@/components/SchoolDataManagement";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  readDirectory,
  saveDirectory,
  directoryErrors,
  type DirectoryDraft,
  readHistoricalImport, saveHistoricalImport,
} from "@/lib/excel-import";
import { readStandardImport, standardWorkbook, type StandardDraft } from "@/lib/standard-import";
import { saveStandardImport } from "@/lib/excel-import";
import { downloadBlob } from "@/lib/exporter";
import { historicalErrors, type HistoricalDraft } from "@/lib/historical-import";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Database, FileSpreadsheet, UploadCloud } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/import")({
  component: ImportPage,
});

export function ImportPage() {
  const queryClient = useQueryClient();
  const [standard,setStandard]=useState<StandardDraft|null>(null);
  const [draft, setDraft] = useState<DirectoryDraft | null>(null);
  const [historical, setHistorical] = useState<HistoricalDraft | null>(null);
  const [useRoster,setUseRoster] = useState(true);
  const [result, setResult] = useState<{ teachers: number; classes: number; subjects?: number; mappings?: number } | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const errors = historical ? historicalErrors(historical) : draft ? directoryErrors(draft) : [];
  const [parseError, setParseError] = useState<string | null>(null);

  const fileNames = useMemo(() => files.map((file) => file.name).join(", "), [files]);

  async function handleFiles(nextFiles: File[]) {
    setConfirmOpen(false);
    setReviewed(false);
    setFiles(nextFiles);
    setResult(null);
    setDraft(null);
    setHistorical(null);
    setStandard(null);
    setUseRoster(true);
    setParseError(null);
    if (nextFiles.length === 0) return;
    setParsing(true);
    try {
      const canonical=await readStandardImport(nextFiles);
      if(canonical){setStandard(canonical);setUseRoster(false);}
      else {const curriculum = await readHistoricalImport(nextFiles);
      if (curriculum) setHistorical(curriculum);
      else setDraft(await readDirectory(nextFiles));}
      toast.success("Excel preview ready");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not read Excel file";
      setParseError(message);
      toast.error(message);
    } finally {
      setParsing(false);
    }
  }

  async function runImport() {
    if ((!draft && !historical && !standard) || !reviewed || importing || errors.length) return;
    setConfirmOpen(false);
    setImporting(true);
    setResult(null);
    try {
      const imported = standard ? await saveStandardImport(standard,useRoster) : historical ? await saveHistoricalImport(historical,useRoster) : await saveDirectory(draft!);
      setResult(imported);
      setDraft(null);
      setHistorical(null);
      setStandard(null);
      setReviewed(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["teachers"] }),
        queryClient.invalidateQueries({ queryKey: ["classes"] }),
        queryClient.invalidateQueries({ queryKey: ["subjects"] }),
        queryClient.invalidateQueries({ queryKey: ["class_subjects"] }),
      ]);
      toast.success("Imported into Supabase");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Import failed. Check Supabase URL/key and database migration.",
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Excel Import</h1>
          <p className="mt-1 text-muted-foreground">
            Set up school data from a standard workbook or import an existing historical timetable.
          </p>
        </div>
        <Badge variant="secondary" className="w-fit">
          Excel (.xlsx)
        </Badge>
      </header>

      <Alert>
        <Database className="h-4 w-4" />
        <AlertTitle>Before importing</AlertTitle>
        <AlertDescription>
          Review and correct your school records before saving. The complete import is saved
          together; a failed import saves no changes.
        </AlertDescription>
      </Alert>

      <Card className="p-5 space-y-3"><h2 className="text-xl font-semibold">Standard school setup</h2><p className="text-sm text-muted-foreground">No previous timetable required. Fill Teachers, Classes, Subjects and Curriculum. Download the blank workbook or inspect illustrative sample rows.</p><div className="flex flex-wrap gap-2">{[false,true].map(sample=><Button key={String(sample)} variant="outline" onClick={async()=>{try{const bytes=await standardWorkbook(sample).xlsx.writeBuffer();downloadBlob(new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),sample?"Campusora-sample.xlsx":"Campusora-blank.xlsx");}catch(e){toast.error(String(e));}}}>{sample?"Download sample template":"Download blank template"}</Button>)}</div></Card>
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">Upload Excel files</h2>
            <p className="text-sm text-muted-foreground">
              Upload a standard workbook (or its separate sheets). For historical import select CLASS TT and the staff short-code workbook together.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              className="max-w-md"
              type="file"
              accept=".xlsx"
              disabled={parsing || importing}
              multiple
              onChange={(event) => handleFiles(Array.from(event.target.files ?? []))}
            />
            <Button
              onClick={() => setConfirmOpen(true)}
              disabled={(!draft && !historical && !standard) || parsing || importing || errors.length > 0 || !reviewed}
            >
              {importing ? (
                "Importing..."
              ) : (
                <>
                  <UploadCloud className="mr-2 h-4 w-4" />
                  Review and import
                </>
              )}
            </Button>
          </div>
        </div>
        {fileNames && (
          <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
            <FileSpreadsheet className="h-4 w-4" />
            <span className="truncate">{fileNames}</span>
          </div>
        )}
      </Card>

      {parsing && <Card className="p-5 text-sm text-muted-foreground">Reading Excel files...</Card>}
      {parseError && (
        <Alert variant="destructive">
          <AlertTitle>Excel could not be read</AlertTitle>
          <AlertDescription>{parseError}</AlertDescription>
        </Alert>
      )}

      {standard&&<Card className="p-5 space-y-4"><h2 className="font-semibold">Review standard school data</h2>{(["teachers","classes","subjects","mappings"] as const).map(section=><details key={section} open={section==="mappings"}><summary className="cursor-pointer font-medium">{section==="mappings"?"Curriculum":section} ({standard[section].length})</summary><div className="overflow-auto max-h-80"><table className="text-sm w-full text-left"><thead><tr>{Object.keys(standard[section][0]??{}).map(k=><th key={k} className="p-2">{k}</th>)}</tr></thead><tbody>{standard[section].map((row,i)=><tr key={i} className="border-t">{Object.keys(standard[section][0]??{}).map(k=><td key={k} className="p-2">{typeof (row as Record<string,unknown>)[k]==="object"?JSON.stringify((row as Record<string,unknown>)[k]):String((row as Record<string,unknown>)[k]??"")}</td>)}</tr>)}</tbody></table></div></details>)}<p className="text-sm text-muted-foreground">{standard.warnings.join(" ")}</p>{standard.replace_curriculum&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={useRoster} onChange={e=>{setUseRoster(e.target.checked);setReviewed(false);}}/>Deactivate records outside this complete school workbook.</label>}<label className="flex gap-2 text-sm"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>I reviewed the records and understand that matching records are updated and listed class curriculum is replaced when supplied.</label></Card>}
      {draft && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-2">
            <StatCard label="Teachers" value={draft.teachers.length} />
            <StatCard label="Classes" value={draft.classes.length} />
          </div>

          <fieldset disabled={importing} className="grid gap-5 lg:grid-cols-2">
            {(["teachers", "classes"] as const).map((section) => (
              <Card key={section} className="min-w-0 p-4">
                <h2 className="font-semibold capitalize">{section}</h2>
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-card">
                      <tr>
                        <th>#</th>
                        {section === "teachers" ? (
                          <>
                            <th>Short form</th>
                            <th>Teacher name</th>
                          </>
                        ) : (
                          <th>Class name</th>
                        )}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {draft[section].map((row, index) => (
                        <tr key={index}>
                          <td>{index + 1}</td>
                          {Object.entries(row).map(([key, value]) => (
                            <td key={key} className="p-1">
                              <Input
                                aria-label={section + " row " + (index + 1) + " " + key}
                                value={value}
                                className={key === "code" ? "w-24" : "min-w-40"}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  setDraft({
                                    ...draft,
                                    [section]: draft[section].map((item, i) =>
                                      i === index ? { ...item, [key]: next } : item,
                                    ),
                                  });
                                  setReviewed(false);
                                }}
                              />
                            </td>
                          ))}
                          <td>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setDraft({
                                  ...draft,
                                  [section]: draft[section].filter((_, i) => i !== index),
                                });
                                setReviewed(false);
                              }}
                            >
                              Remove
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
            {errors.length > 0 && (
              <Alert variant="destructive">
                <AlertTitle>Correct these rows before importing</AlertTitle>
                <AlertDescription>
                  <ul>
                    {errors.map((error, i) => (
                      <li key={i}>{error}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
            <label className="flex gap-2 items-center lg:col-span-2">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              I reviewed the teacher names, short forms and classes.
            </label>
          </fieldset>
        </>
      )}
      {historical && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <StatCard label="Teachers" value={historical.teachers.length} />
            <StatCard label="Classes" value={historical.classes.length} />
            <StatCard label="Subjects" value={historical.subjects.length} />
            <StatCard label="Parallel periods" value={historical.paired} />
          </div>
          <Card className="p-5 space-y-4">
            <h2 className="font-semibold">Review imported curriculum</h2>
            <p className="text-sm text-muted-foreground">{historical.occupied} occupied timetable cells. The engine uses these weekly subject counts and observed daily patterns to generate new placements.</p>
            <details>
              <summary className="cursor-pointer font-medium">Staff names and teaching subjects</summary>
              <div className="max-h-96 overflow-auto mt-3">
                <table className="w-full text-sm text-left">
                  <thead><tr><th>Code</th><th>Name</th><th>Designation</th><th>Subjects</th></tr></thead>
                  <tbody>{historical.teachers.map((t,i)=><tr key={t.code}>
                    <td>{t.code}</td><td className="p-1"><Input disabled={importing} value={t.full_name} aria-label={"Name for "+t.code}
                      onChange={e=>{setHistorical({...historical,teachers:historical.teachers.map((x,j)=>i===j?{...x,full_name:e.target.value}:x)});setReviewed(false);}} /></td>
                    <td>{t.designation}</td><td>{t.subjects.join(", ")}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
            <details>
              <summary className="cursor-pointer font-medium">Class subject periods</summary>
              <div className="max-h-96 overflow-auto mt-3">
                <table className="w-full text-sm text-left">
                  <thead><tr><th>Class</th><th>Subject</th><th>Periods/week</th><th>Split</th><th>Daily pattern</th><th>Source code</th></tr></thead>
                  <tbody>{historical.mappings.map((m,i)=><tr key={i}><td>{m.class_name}</td><td>{m.subject_name}</td>
                    <td>{m.periods_per_week}</td><td>{m.parallel_group || "—"}</td><td>{m.daily_pattern ? (m.daily_pattern.reference_period ? "Daily · P"+m.daily_pattern.reference_period : "Daily · flexible") : "—"}</td><td>{m.source_code}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
            {historical.mappings.some(m=>!m.teacher_code) && <div className="space-y-2">
              <h3 className="font-medium">Unlisted teacher codes</h3>
              <p className="text-sm text-muted-foreground">Select a qualified pool or individual teacher. The source code stays in the record; no name is guessed.</p>
              {[...new Map(historical.mappings.filter(m=>!m.teacher_code).map(m=>[m.source_code+" / "+m.subject_name,m])).entries()].map(([key,m])=>{
                const qualified=historical.teachers.filter(t=>t.subjects.includes(m.subject_name.replace(/ \((Local|Migration)\)$/,"")));
                return <label key={key} className="grid gap-1 text-sm sm:grid-cols-2 items-center"><span>{key}</span>
                  <select className="rounded border bg-background p-2" disabled={importing}
                    value={m.candidate_teacher_codes.length===1?m.candidate_teacher_codes[0]:"pool"}
                    onChange={e=>{const selected=e.target.value;setHistorical({...historical,mappings:historical.mappings.map(x=>x.source_code===m.source_code&&x.subject_name===m.subject_name?{...x,candidate_teacher_codes:selected==="pool"?qualified.map(t=>t.code):[selected]}:x)});setReviewed(false);}}>
                    <option value="pool">Smart engine — {qualified.map(t=>t.code).join(", ") || "no eligible teachers"}</option>
                    {qualified.map(t=><option key={t.code} value={t.code}>{t.code} — {t.full_name}</option>)}
                  </select>
                </label>;
              })}
            </div>}
            <ul className="list-disc pl-5 text-sm text-muted-foreground space-y-1">{historical.warnings.map(w=><li key={w}>{w}</li>)}</ul>
            {errors.length>0 && <Alert variant="destructive"><AlertTitle>Resolve before importing</AlertTitle><AlertDescription>{errors.join("; ")}</AlertDescription></Alert>}
            <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={useRoster} disabled={importing} onChange={e=>{setUseRoster(e.target.checked);setReviewed(false);}} />
              Use only uploaded teachers, classes and subjects for new schedules (other records become inactive; saved schedules stay intact).
            </label>
            <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={reviewed} disabled={importing} onChange={e=>setReviewed(e.target.checked)} />
              I reviewed the workbook, teacher pools and proposed limits. Replace weekly subject requirements for these classes. Saved schedules remain unchanged.
            </label>
          </Card>
        </>
      )}
      <SchoolDataManagement />
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save these records to the school database?</AlertDialogTitle>
            <AlertDialogDescription>
              {standard ? `Save ${standard.teachers.length} teachers, ${standard.classes.length} classes, ${standard.subjects.length} subjects and ${standard.mappings.length} curriculum rows? ${standard.replace_curriculum?"All curriculum for the listed classes will be replaced. ":""}${useRoster&&standard.replace_curriculum?"Other records become inactive. ":""}Saved schedules remain unchanged.` : historical ? `Import ${historical.teachers.length} teachers, ${historical.classes.length} classes and ${historical.subjects.length} subjects? This replaces curriculum for the uploaded classes and resets uploaded staff planning limits to the reviewed proposals. ${useRoster?"Other teachers, classes and subjects become inactive. ":""}Saved schedules remain unchanged.` :
                `Import ${draft?.teachers.length} teachers and ${draft?.classes.length} classes? Matching short forms update teacher names. Existing classes are kept.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Back to editing</AlertDialogCancel>
            <AlertDialogAction
              disabled={importing || !reviewed || errors.length > 0}
              onClick={runImport}
            >
              Confirm and save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {result && (
        <Alert>
          <UploadCloud className="h-4 w-4" />
          <AlertTitle>Import complete</AlertTitle>
          <AlertDescription>
            {result.subjects !== undefined ? <>Saved {result.teachers} teachers, {result.classes} classes and {result.subjects} subjects. <a className="underline font-medium" href="/generate">Open Generate</a> to review the plan and generate a schedule.</> :
              <>Saved {result.teachers} teachers and added {result.classes} new classes.</>}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </Card>
  );
}

