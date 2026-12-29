import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { teachersQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { useState } from "react";
import { Pencil, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/teachers")({
  loader: ({ context }) => context.queryClient.ensureQueryData(teachersQuery),
  component: TeachersPage,
});

type Teacher = {
  id: string;
  serial_no: number | null;
  code: string;
  full_name: string;
  designation: string;
  category: "TGT" | "PGT" | "Special" | "Admin";
  subject: string;
  max_main_periods: number;
  max_remedial: number;
  max_evening: number;
  is_active: boolean;
  notes: string | null;
};

const emptyTeacher: Partial<Teacher> = {
  serial_no: null,
  code: "",
  full_name: "",
  designation: "",
  category: "TGT",
  subject: "",
  max_main_periods: 24,
  max_remedial: 0,
  max_evening: 0,
  is_active: true,
  notes: "",
};

function TeachersPage() {
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const activeCount = teachers.filter(t=>t.is_active).length;
  const [editing, setEditing] = useState<Partial<Teacher> | null>(null);
  const [open, setOpen] = useState(false);

  const filtered = teachers.filter((t) => {
    if (!showInactive && !t.is_active) return false;
    const s = search.toLowerCase();
    return (
      t.full_name.toLowerCase().includes(s) ||
      t.code.toLowerCase().includes(s) ||
      t.designation.toLowerCase().includes(s) ||
      t.subject.toLowerCase().includes(s)
    );
  });

  const save = useMutation({
    mutationFn: async (t: Partial<Teacher>) => {
      const code = (t.code ?? "").trim().toUpperCase();
      const fullName = (t.full_name ?? "").trim();
      const designation = (t.designation ?? "").trim();
      const subject = (t.subject ?? "").trim();
      if (!code || !fullName || !designation || !subject) {
        throw new Error("Code, name, designation, and subject are required.");
      }
      const payload = {
        serial_no: t.serial_no === null || t.serial_no === undefined ? null : Number(t.serial_no),
        code,
        full_name: fullName,
        designation,
        category: (t.category ?? "TGT") as Teacher["category"],
        subject,
        max_main_periods: Number(t.max_main_periods) || 0,
        max_remedial: Number(t.max_remedial) || 0,
        max_evening: Number(t.max_evening) || 0,
        is_active: t.is_active ?? true,
        notes: (t.notes ?? "").trim() || null,
      };
      if (t.id) {
        const { error } = await supabase.from("teachers").update(payload).eq("id", t.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("teachers").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["teachers"] });
      setOpen(false);
      setEditing(null);
      toast.success("Teacher saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("teachers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["teachers"] });
      toast.success("Teacher deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="p-2 sm:p-4 lg:p-6 max-w-7xl mx-auto">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Teachers</h1>
          <p className="text-muted-foreground mt-1">{activeCount} active staff members</p>
        </div>
        <Dialog
          open={open}
          onOpenChange={(value) => {
            setOpen(value);
            if (!value) setEditing(null);
          }}
        >
          <DialogTrigger asChild>
            <Button onClick={() => setEditing(emptyTeacher)}>
              <Plus className="h-4 w-4 mr-1" />
              Add Teacher
            </Button>
          </DialogTrigger>
          <TeacherDialog
            editing={editing}
            setEditing={setEditing}
            onSave={(t) => save.mutate(t)}
            saving={save.isPending}
          />
        </Dialog>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">{[{label:"Total teachers",value:teachers.length,tone:"stat-sage"},{label:"Active teachers",value:activeCount,tone:"stat-leaf"},{label:"Inactive teachers",value:teachers.length-activeCount,tone:"stat-sand"}].map(item=><Card key={item.label} className={item.tone+" p-4 border-0 shadow-none"}><div className="text-2xl font-semibold tabular-nums">{item.value}</div><div className="text-sm">{item.label}</div></Card>)}</div>
      <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/> Show archived/inactive staff ({teachers.length-activeCount})</label>
      <Input
        placeholder="Search teachers..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="mb-4 max-w-md"
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 w-10">#</th>
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Designation</th>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Cat.</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Max</th>
                <th className="px-3 py-2 text-right">Rem.</th>
                <th className="px-3 py-2 text-right">Eve.</th>
                <th className="px-3 py-2 w-20"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id} className="border-t hover:bg-muted/30">
                  <td className="px-3 py-2 text-muted-foreground">{t.serial_no}</td>
                  <td className="px-3 py-2 font-mono font-medium">{t.code}</td>
                  <td className="px-3 py-2 font-medium">{t.full_name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{t.designation}</td>
                  <td className="px-3 py-2">{t.subject}</td>
                  <td className="px-3 py-2">
                    <Badge variant="secondary">{t.category}</Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={t.is_active ? "default" : "outline"}>
                      {t.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.max_main_periods}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.max_remedial}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.max_evening}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1 justify-end">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          setEditing(t);
                          setOpen(true);
                        }}
                        aria-label={`Edit ${t.full_name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => {
                          if (confirm(`Delete ${t.full_name}?`)) remove.mutate(t.id);
                        }}
                        aria-label={`Delete ${t.full_name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function TeacherDialog({
  editing,
  setEditing,
  onSave,
  saving,
}: {
  editing: Partial<Teacher> | null;
  setEditing: (t: Partial<Teacher> | null) => void;
  onSave: (t: Partial<Teacher>) => void;
  saving: boolean;
}) {
  if (!editing) return null;
  const set = <K extends keyof Teacher>(k: K, v: Teacher[K]) => setEditing({ ...editing, [k]: v });
  return (
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{editing.id ? "Edit Teacher" : "Add Teacher"}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Serial No.</Label>
          <Input
            type="number"
            value={editing.serial_no ?? ""}
            onChange={(e) => set("serial_no", e.target.value ? Number(e.target.value) : null)}
          />
        </div>
        <div>
          <Label>Code</Label>
          <Input
            value={editing.code ?? ""}
            onChange={(e) => set("code", e.target.value.toUpperCase())}
          />
        </div>
        <div>
          <Label>Category</Label>
          <Select
            value={editing.category ?? "TGT"}
            onValueChange={(v) => set("category", v as Teacher["category"])}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TGT">TGT</SelectItem>
              <SelectItem value="PGT">PGT</SelectItem>
              <SelectItem value="Special">Special</SelectItem>
              <SelectItem value="Admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end gap-2 pb-2">
          <Checkbox
            checked={editing.is_active ?? true}
            onCheckedChange={(value) => set("is_active", value === true)}
            id="teacher-active"
          />
          <Label htmlFor="teacher-active">Active teacher</Label>
        </div>
        <div className="col-span-2">
          <Label>Full Name</Label>
          <Input
            value={editing.full_name ?? ""}
            onChange={(e) => set("full_name", e.target.value)}
          />
        </div>
        <div>
          <Label>Designation</Label>
          <Input
            value={editing.designation ?? ""}
            onChange={(e) => set("designation", e.target.value)}
          />
        </div>
        <div>
          <Label>Subject</Label>
          <Input value={editing.subject ?? ""} onChange={(e) => set("subject", e.target.value)} />
        </div>
        <div>
          <Label>Max Main Periods</Label>
          <Input
            type="number"
            min={0}
            value={editing.max_main_periods ?? 0}
            onChange={(e) => set("max_main_periods", Number(e.target.value))}
          />
        </div>
        <div>
          <Label>Max Remedial</Label>
          <Input
            type="number"
            min={0}
            value={editing.max_remedial ?? 0}
            onChange={(e) => set("max_remedial", Number(e.target.value))}
          />
        </div>
        <div>
          <Label>Max Evening</Label>
          <Input
            type="number"
            min={0}
            value={editing.max_evening ?? 0}
            onChange={(e) => set("max_evening", Number(e.target.value))}
          />
        </div>
        <div>
          <Label>Notes</Label>
          <Input value={editing.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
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
