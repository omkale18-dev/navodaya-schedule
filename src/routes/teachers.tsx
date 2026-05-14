import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { teachersQuery } from "@/lib/queries";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { Pencil, Trash2, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/teachers")({
  loader: ({ context }) => context.queryClient.ensureQueryData(teachersQuery),
  component: TeachersPage,
});

type Teacher = {
  id: string; serial_no: number | null; code: string; full_name: string;
  designation: string; category: string; subject: string;
  max_main_periods: number; max_remedial: number; max_evening: number; is_active: boolean;
};

const empty: Partial<Teacher> = {
  code: "", full_name: "", designation: "", category: "TGT",
  subject: "", max_main_periods: 24, max_remedial: 0, max_evening: 0, is_active: true,
};

function TeachersPage() {
  const { data: teachers } = useSuspenseQuery(teachersQuery);
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Partial<Teacher> | null>(null);
  const [open, setOpen] = useState(false);

  const filtered = teachers.filter((t) => {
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
      const payload = {
        code: t.code ?? "",
        full_name: t.full_name ?? "",
        designation: t.designation ?? "",
        category: (t.category ?? "TGT") as any,
        subject: t.subject ?? "",
        max_main_periods: Number(t.max_main_periods) || 0,
        max_remedial: Number(t.max_remedial) || 0,
        max_evening: Number(t.max_evening) || 0,
        is_active: t.is_active ?? true,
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
    <div className="p-8 max-w-7xl mx-auto">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Teachers</h1>
          <p className="text-muted-foreground mt-1">{teachers.length} staff members</p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => setEditing(empty)}><Plus className="h-4 w-4 mr-1" />Add Teacher</Button>
          </DialogTrigger>
          <TeacherDialog editing={editing} setEditing={setEditing} onSave={(t) => save.mutate(t)} saving={save.isPending} />
        </Dialog>
      </header>

      <Input
        placeholder="Search by name, code, designation, subject..."
        value={search} onChange={(e) => setSearch(e.target.value)}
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
                  <td className="px-3 py-2">{t.full_name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{t.designation}</td>
                  <td className="px-3 py-2">{t.subject}</td>
                  <td className="px-3 py-2"><Badge variant="secondary">{t.category}</Badge></td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.max_main_periods}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.max_remedial}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.max_evening}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1 justify-end">
                      <Button size="icon" variant="ghost" onClick={() => { setEditing(t); setOpen(true); }}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => {
                        if (confirm(`Delete ${t.full_name}?`)) remove.mutate(t.id);
                      }}>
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
  editing, setEditing, onSave, saving,
}: {
  editing: Partial<Teacher> | null;
  setEditing: (t: Partial<Teacher> | null) => void;
  onSave: (t: Partial<Teacher>) => void;
  saving: boolean;
}) {
  if (!editing) return null;
  const set = (k: keyof Teacher, v: any) => setEditing({ ...editing, [k]: v });
  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing.id ? "Edit Teacher" : "Add Teacher"}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Code</Label><Input value={editing.code ?? ""} onChange={(e) => set("code", e.target.value.toUpperCase())} /></div>
        <div>
          <Label>Category</Label>
          <Select value={editing.category} onValueChange={(v) => set("category", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TGT">TGT</SelectItem>
              <SelectItem value="PGT">PGT</SelectItem>
              <SelectItem value="Special">Special</SelectItem>
              <SelectItem value="Admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2"><Label>Full Name</Label><Input value={editing.full_name ?? ""} onChange={(e) => set("full_name", e.target.value)} /></div>
        <div><Label>Designation</Label><Input value={editing.designation ?? ""} onChange={(e) => set("designation", e.target.value)} /></div>
        <div><Label>Subject</Label><Input value={editing.subject ?? ""} onChange={(e) => set("subject", e.target.value)} /></div>
        <div><Label>Max Periods</Label><Input type="number" value={editing.max_main_periods ?? 0} onChange={(e) => set("max_main_periods", e.target.value)} /></div>
        <div><Label>Remedial</Label><Input type="number" value={editing.max_remedial ?? 0} onChange={(e) => set("max_remedial", e.target.value)} /></div>
        <div><Label>Evening</Label><Input type="number" value={editing.max_evening ?? 0} onChange={(e) => set("max_evening", e.target.value)} /></div>
      </div>
      <DialogFooter>
        <Button onClick={() => onSave(editing)} disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}
