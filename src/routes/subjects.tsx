import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { subjectsQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/subjects")({
  loader: ({ context }) => context.queryClient.ensureQueryData(subjectsQuery),
  component: SubjectsPage,
});

type Subject = {
  id: string;
  name: string;
  subject_type: "Core" | "Special" | "Parallel";
  is_parallel: boolean;
  parallel_partner_id: string | null;
  applicable_groups: string[];
};

const NO_SUBJECT = "__none__";
const classGroups = ["Junior", "Middle", "Senior"];

const emptySubject: Partial<Subject> = {
  name: "",
  subject_type: "Core",
  is_parallel: false,
  parallel_partner_id: null,
  applicable_groups: ["Junior", "Middle", "Senior"],
};

const typeColor: Record<string, string> = {
  Core: "bg-blue-100 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200",
  Special: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  Parallel: "bg-purple-100 text-purple-900 dark:bg-purple-950/40 dark:text-purple-200",
};

function SubjectsPage() {
  const { data: subjects } = useSuspenseQuery(subjectsQuery);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<Subject> | null>(null);
  const [open, setOpen] = useState(false);
  const groups = ["Core", "Special", "Parallel"];

  const save = useMutation({
    mutationFn: async (subject: Partial<Subject>) => {
      const name = (subject.name ?? "").trim();
      if (!name) throw new Error("Subject name is required.");
      const payload = {
        name,
        subject_type: (subject.subject_type ?? "Core") as Subject["subject_type"],
        is_parallel: subject.is_parallel ?? false,
        parallel_partner_id: subject.parallel_partner_id || null,
        applicable_groups: subject.applicable_groups?.length ? subject.applicable_groups : [],
      };
      if (subject.id) {
        const { error } = await supabase.from("subjects").update(payload).eq("id", subject.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("subjects").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subjects"] });
      setOpen(false);
      setEditing(null);
      toast.success("Subject saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("subjects").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subjects"] });
      qc.invalidateQueries({ queryKey: ["class_subjects"] });
      toast.success("Subject deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="p-2 sm:p-4 lg:p-6 max-w-7xl mx-auto">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Subjects</h1>
          <p className="text-muted-foreground mt-1">{subjects.length} subjects in catalog</p>
        </div>
        <Dialog
          open={open}
          onOpenChange={(value) => {
            setOpen(value);
            if (!value) setEditing(null);
          }}
        >
          <DialogTrigger asChild>
            <Button onClick={() => setEditing(emptySubject)}>
              <Plus className="h-4 w-4 mr-1" />
              Add Subject
            </Button>
          </DialogTrigger>
          <SubjectDialog
            editing={editing}
            setEditing={setEditing}
            subjects={subjects}
            onSave={(subject) => save.mutate(subject)}
            saving={save.isPending}
          />
        </Dialog>
      </header>

      <div className="space-y-6">
        {groups.map((g) => {
          const items = subjects.filter((s) => s.subject_type === g);
          return (
            <section key={g}>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                {g} ({items.length})
              </h2>
              <Card className="overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left">
                    <tr>
                      <th className="px-3 py-2">Subject</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Parallel</th>
                      <th className="px-3 py-2">Applicable Groups</th>
                      <th className="px-3 py-2 w-20"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((s) => (
                      <tr key={s.id} className="border-t">
                        <td className="px-3 py-2 font-medium">{s.name}</td>
                        <td className="px-3 py-2">
                          <Badge className={typeColor[s.subject_type]} variant="secondary">
                            {s.subject_type}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {s.is_parallel ? "Yes" : "-"}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {(s.applicable_groups ?? []).join(", ") || "-"}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                setEditing(s);
                                setOpen(true);
                              }}
                              aria-label={`Edit ${s.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                if (
                                  confirm(
                                    `Delete ${s.name}? Class mappings using this subject will also be removed.`,
                                  )
                                )
                                  remove.mutate(s.id);
                              }}
                              aria-label={`Delete ${s.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function SubjectDialog({
  editing,
  setEditing,
  subjects,
  onSave,
  saving,
}: {
  editing: Partial<Subject> | null;
  setEditing: (subject: Partial<Subject> | null) => void;
  subjects: Subject[];
  onSave: (subject: Partial<Subject>) => void;
  saving: boolean;
}) {
  if (!editing) return null;
  const set = <K extends keyof Subject>(k: K, v: Subject[K]) => setEditing({ ...editing, [k]: v });
  const toggleGroup = (group: string, checked: boolean) => {
    const next = new Set(editing.applicable_groups ?? []);
    if (checked) next.add(group);
    else next.delete(group);
    set("applicable_groups", Array.from(next));
  };

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing.id ? "Edit Subject" : "Add Subject"}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label>Subject Name</Label>
          <Input value={editing.name ?? ""} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div>
          <Label>Type</Label>
          <Select
            value={editing.subject_type ?? "Core"}
            onValueChange={(v) => set("subject_type", v as Subject["subject_type"])}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Core">Core</SelectItem>
              <SelectItem value="Special">Special</SelectItem>
              <SelectItem value="Parallel">Parallel</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end gap-2 pb-2">
          <Checkbox
            checked={editing.is_parallel ?? false}
            onCheckedChange={(value) => set("is_parallel", value === true)}
            id="subject-parallel"
          />
          <Label htmlFor="subject-parallel">Parallel subject</Label>
        </div>
        <div className="col-span-2">
          <Label>Parallel Partner</Label>
          <Select
            value={editing.parallel_partner_id ?? NO_SUBJECT}
            onValueChange={(v) => set("parallel_partner_id", v === NO_SUBJECT ? null : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_SUBJECT}>None</SelectItem>
              {subjects
                .filter((subject) => subject.id !== editing.id)
                .map((subject) => (
                  <SelectItem key={subject.id} value={subject.id}>
                    {subject.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 space-y-2">
          <Label>Applicable Groups</Label>
          <div className="grid grid-cols-3 gap-2">
            {classGroups.map((group) => (
              <label key={group} className="flex items-center gap-2 rounded border p-2 text-sm">
                <Checkbox
                  checked={(editing.applicable_groups ?? []).includes(group)}
                  onCheckedChange={(value) => toggleGroup(group, value === true)}
                />
                {group}
              </label>
            ))}
          </div>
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
