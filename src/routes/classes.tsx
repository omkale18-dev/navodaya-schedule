import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { classesQuery, teachersQuery, subjectsQuery, classSubjectsQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Pencil, Plus, Trash2, BookOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/classes")({
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(classesQuery);
    context.queryClient.ensureQueryData(teachersQuery);
    context.queryClient.ensureQueryData(subjectsQuery);
    context.queryClient.ensureQueryData(classSubjectsQuery);
  },
  component: ClassesPage,
});

type ClassRow = {
  id: string;
  name: string;
  group_type: "Junior" | "Middle" | "Senior";
  stream: string;
  class_teacher_id: string | null;
  associate_teacher_id: string | null;
  display_order: number;
};

type ClassSubjectRow = {
  id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string | null;
  parallel_teacher_id: string | null;
  periods_per_week: number;
};

const NO_TEACHER = "__none__";

const emptyClass: Partial<ClassRow> = {
  name: "",
  group_type: "Junior",
  stream: "General",
  class_teacher_id: null,
  associate_teacher_id: null,
  display_order: 0,
};

const groupColor: Record<string, string> = {
  Junior: "bg-blue-100 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200",
  Middle: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  Senior: "bg-purple-100 text-purple-900 dark:bg-purple-950/40 dark:text-purple-200",
};

function ClassesPage() {
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const activeTeachers=teachers.filter(t=>t.is_active);
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const { data: classSubjects } = useSuspenseQuery(classSubjectsQuery);
  const qc = useQueryClient();

  const [editingClass, setEditingClass] = useState<Partial<ClassRow> | null>(null);
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id ?? "");
  const [editingMapping, setEditingMapping] = useState<Partial<ClassSubjectRow> | null>(null);
  const [mappingDialogOpen, setMappingDialogOpen] = useState(false);

  const teacherById = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? classes[0];
  const mappings = classSubjects
    .filter((m) => m.class_id === selectedClass?.id)
    .sort((a, b) =>
      (subjectById.get(a.subject_id)?.name ?? "").localeCompare(
        subjectById.get(b.subject_id)?.name ?? "",
      ),
    );

  const grouped = ["Junior", "Middle", "Senior"].map((g) => ({
    group: g,
    items: classes.filter((c) => c.group_type === g),
  }));

  const saveClass = useMutation({
    mutationFn: async (row: Partial<ClassRow>) => {
      const name = (row.name ?? "").trim().toUpperCase();
      if (!name) throw new Error("Class name is required.");
      if(row.associate_teacher_id&&row.associate_teacher_id===row.class_teacher_id)throw Error("Choose different class and associate teachers.");
      const payload = {
        name,
        group_type: (row.group_type ?? "Junior") as ClassRow["group_type"],
        stream: (row.stream ?? "General").trim() || "General",
        class_teacher_id: row.class_teacher_id || null,
        associate_teacher_id: row.associate_teacher_id || null,
        display_order: Number(row.display_order) || 0,
      };
      if (row.id) {
        const { error } = await supabase.from("classes").update(payload).eq("id", row.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("classes").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["classes"] });
      setClassDialogOpen(false);
      setEditingClass(null);
      toast.success("Class saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeClass = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("classes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["classes"] });
      qc.invalidateQueries({ queryKey: ["class_subjects"] });
      if (selectedClassId)
        setSelectedClassId(classes.find((c) => c.id !== selectedClassId)?.id ?? "");
      toast.success("Class deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveMapping = useMutation({
    mutationFn: async (row: Partial<ClassSubjectRow>) => {
      if (!selectedClass?.id) throw new Error("Select a class first.");
      if (!row.subject_id) throw new Error("Subject is required.");
      const payload = {
        class_id: selectedClass.id,
        subject_id: row.subject_id,
        teacher_id: row.teacher_id || null,
        parallel_teacher_id: row.parallel_teacher_id || null,
        periods_per_week: Math.max(1, Number(row.periods_per_week) || 1),
      };
      if (row.id) {
        const { error } = await supabase.from("class_subjects").update(payload).eq("id", row.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("class_subjects").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["class_subjects"] });
      setMappingDialogOpen(false);
      setEditingMapping(null);
      toast.success("Subject mapping saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMapping = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("class_subjects").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["class_subjects"] });
      toast.success("Subject mapping removed");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Classes</h1>
          <p className="text-muted-foreground mt-1">{classes.length} classes across 3 groups</p>
        </div>
        <Dialog
          open={classDialogOpen}
          onOpenChange={(value) => {
            setClassDialogOpen(value);
            if (!value) setEditingClass(null);
          }}
        >
          <DialogTrigger asChild>
            <Button
              onClick={() => setEditingClass({ ...emptyClass, display_order: classes.length + 1 })}
            >
              <Plus className="h-4 w-4 mr-1" />
              Add Class
            </Button>
          </DialogTrigger>
          <ClassDialog
            editing={editingClass}
            setEditing={setEditingClass}
            teachers={activeTeachers}
            onSave={(row) => saveClass.mutate(row)}
            saving={saveClass.isPending}
          />
        </Dialog>
      </header>

      <div className="space-y-6">
        {grouped.map(({ group, items }) => (
          <section key={group}>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
              {group} ({items.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((c) => {
                const ct = c.class_teacher_id ? teacherById.get(c.class_teacher_id) : null;
                const count = classSubjects.filter((m) => m.class_id === c.id).length;
                return (
                  <Card key={c.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-lg font-semibold">{c.name}</div>
                        <div className="text-xs text-muted-foreground">Order {c.display_order}</div>
                      </div>
                      <Badge className={groupColor[c.group_type]} variant="secondary">
                        {c.group_type}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      <div>Stream: {c.stream}</div>
                      <div>Class teacher: {ct?.code ?? "-"}</div><div>Associate: {c.associate_teacher_id?teacherById.get(c.associate_teacher_id)?.code??"—":"—"}</div>
                      <div>Subjects: {count}</div>
                    </div>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setSelectedClassId(c.id)}>
                        <BookOpen className="h-3.5 w-3.5 mr-1" />
                        Map
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditingClass(c);
                          setClassDialogOpen(true);
                        }}
                        aria-label={`Edit ${c.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          if (
                            confirm(`Delete ${c.name}? Its subject mappings will also be removed.`)
                          )
                            removeClass.mutate(c.id);
                        }}
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <Card className="p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">Class Subject Period Mapping</h2>
            <p className="text-sm text-muted-foreground">
              Set weekly periods and teachers used by the generator.
            </p>
          </div>
          <div className="flex gap-2">
            <Select value={selectedClass?.id ?? ""} onValueChange={setSelectedClassId}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="Select class" />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Dialog
              open={mappingDialogOpen}
              onOpenChange={(value) => {
                setMappingDialogOpen(value);
                if (!value) setEditingMapping(null);
              }}
            >
              <DialogTrigger asChild>
                <Button
                  disabled={!selectedClass}
                  onClick={() =>
                    setEditingMapping({ class_id: selectedClass?.id, periods_per_week: 1 })
                  }
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Subject
                </Button>
              </DialogTrigger>
              <MappingDialog
                editing={editingMapping}
                setEditing={setEditingMapping}
                subjects={subjects}
                teachers={activeTeachers}
                onSave={(row) => saveMapping.mutate(row)}
                saving={saveMapping.isPending}
              />
            </Dialog>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Weekly Periods</th>
                <th className="px-3 py-2">Teacher</th>
                <th className="px-3 py-2">Parallel Teacher</th>
                <th className="px-3 py-2 w-20"></th>
              </tr>
            </thead>
            <tbody>
              {mappings.map((m) => {
                const subject = subjectById.get(m.subject_id);
                const teacher = m.teacher_id ? teacherById.get(m.teacher_id) : null;
                const parallel = m.parallel_teacher_id
                  ? teacherById.get(m.parallel_teacher_id)
                  : null;
                return (
                  <tr key={m.id} className="border-t">
                    <td className="px-3 py-2 font-medium">{subject?.name ?? "Unknown subject"}</td>
                    <td className="px-3 py-2 tabular-nums">{m.periods_per_week}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {teacher ? `${teacher.code} - ${teacher.full_name}` : "-"}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {parallel ? `${parallel.code} - ${parallel.full_name}` : "-"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => {
                            setEditingMapping(m);
                            setMappingDialogOpen(true);
                          }}
                          aria-label="Edit mapping"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => removeMapping.mutate(m.id)}
                          aria-label="Delete mapping"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {mappings.length === 0 && (
                <tr>
                  <td className="px-3 py-8 text-center text-muted-foreground" colSpan={5}>
                    No subject mappings for this class yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function ClassDialog({
  editing,
  setEditing,
  teachers,
  onSave,
  saving,
}: {
  editing: Partial<ClassRow> | null;
  setEditing: (row: Partial<ClassRow> | null) => void;
  teachers: Array<{ id: string; code: string; full_name: string }>;
  onSave: (row: Partial<ClassRow>) => void;
  saving: boolean;
}) {
  if (!editing) return null;
  const set = <K extends keyof ClassRow>(k: K, v: ClassRow[K]) =>
    setEditing({ ...editing, [k]: v });
  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing.id ? "Edit Class" : "Add Class"}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Class Name</Label>
          <Input
            value={editing.name ?? ""}
            onChange={(e) => set("name", e.target.value.toUpperCase())}
          />
        </div>
        <div>
          <Label>Display Order</Label>
          <Input
            type="number"
            value={editing.display_order ?? 0}
            onChange={(e) => set("display_order", Number(e.target.value) || 0)}
          />
        </div>
        <div>
          <Label>Group</Label>
          <Select
            value={editing.group_type ?? "Junior"}
            onValueChange={(v) => set("group_type", v as ClassRow["group_type"])}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Junior">Junior</SelectItem>
              <SelectItem value="Middle">Middle</SelectItem>
              <SelectItem value="Senior">Senior</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>Stream</Label>
          <Input value={editing.stream ?? ""} onChange={(e) => set("stream", e.target.value)} />
        </div>
        <div className="col-span-2">
          <Label>Class Teacher</Label>
          <Select
            value={editing.class_teacher_id ?? NO_TEACHER}
            onValueChange={(v) => set("class_teacher_id", v === NO_TEACHER ? null : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TEACHER}>No teacher</SelectItem>
              {teachers.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.code} - {t.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2"><Label>Associate Class Teacher</Label><Select value={editing.associate_teacher_id??NO_TEACHER} onValueChange={v=>set("associate_teacher_id",v===NO_TEACHER?null:v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value={NO_TEACHER}>No associate</SelectItem>{teachers.filter(t=>t.id!==editing.class_teacher_id).map(t=><SelectItem key={t.id} value={t.id}>{t.code} - {t.full_name}</SelectItem>)}</SelectContent></Select></div>
      </div>
      <DialogFooter>
        <Button onClick={() => onSave(editing)} disabled={saving}>
          {saving ? "Saving..." : "Save"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function MappingDialog({
  editing,
  setEditing,
  subjects,
  teachers,
  onSave,
  saving,
}: {
  editing: Partial<ClassSubjectRow> | null;
  setEditing: (row: Partial<ClassSubjectRow> | null) => void;
  subjects: Array<{ id: string; name: string }>;
  teachers: Array<{ id: string; code: string; full_name: string }>;
  onSave: (row: Partial<ClassSubjectRow>) => void;
  saving: boolean;
}) {
  if (!editing) return null;
  const set = <K extends keyof ClassSubjectRow>(k: K, v: ClassSubjectRow[K]) =>
    setEditing({ ...editing, [k]: v });
  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing.id ? "Edit Subject Mapping" : "Add Subject Mapping"}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label>Subject</Label>
          <Select value={editing.subject_id ?? ""} onValueChange={(v) => set("subject_id", v)}>
            <SelectTrigger>
              <SelectValue placeholder="Select subject" />
            </SelectTrigger>
            <SelectContent>
              {subjects.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>Periods per Week</Label>
          <Input
            type="number"
            min={1}
            value={editing.periods_per_week ?? 1}
            onChange={(e) => set("periods_per_week", Math.max(1, Number(e.target.value) || 1))}
          />
        </div>
        <div>
          <Label>Main Teacher</Label>
          <Select
            value={editing.teacher_id ?? NO_TEACHER}
            onValueChange={(v) => set("teacher_id", v === NO_TEACHER ? null : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TEACHER}>Auto choose</SelectItem>
              {teachers.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.code} - {t.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2">
          <Label>Parallel Teacher</Label>
          <Select
            value={editing.parallel_teacher_id ?? NO_TEACHER}
            onValueChange={(v) => set("parallel_teacher_id", v === NO_TEACHER ? null : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TEACHER}>None</SelectItem>
              {teachers.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.code} - {t.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button onClick={() => onSave(editing)} disabled={saving}>
          {saving ? "Saving..." : "Save"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
