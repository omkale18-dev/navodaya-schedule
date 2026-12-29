import {useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import type {Json} from "@/integrations/supabase/types";
import {Card} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {downloadBlob} from "@/lib/exporter";
import {toast} from "sonner";

export function SchoolDataManagement(){
 const qc=useQueryClient();
 const [backup,setBackup]=useState<Json|null>(null),[scope,setScope]=useState<"schedules"|"school">("schedules");
 const [confirmation,setConfirmation]=useState(""),[busy,setBusy]=useState(false);
 const phrase=scope==="schedules"?"CLEAR SCHEDULES":"RESET SCHOOL";
 async function exportBackup(){
  setBusy(true);setBackup(null);setConfirmation("");
  try{
   const {data,error}=await supabase.rpc("export_school_backup");if(error||!data)throw Error(error?.message??"Backup unavailable");
   downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),"Campusora-school-backup-"+new Date().toISOString().replace(/[:.]/g,"-")+".json");
   setBackup(data);toast.success("School data backup downloaded. Keep it private.");
  }catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 async function reset(){
  if(!backup||confirmation!==phrase||busy)return;
  if(!window.confirm("Permanently delete the selected school records? This cannot be undone from the website."))return;
  setBusy(true);
  try{
   const {error}=await supabase.rpc("reset_school_data",{p_scope:scope,p_confirmation:confirmation,p_backup:backup});if(error)throw Error(error.message);
   setBackup(null);setConfirmation("");await qc.invalidateQueries();toast.success("Selected school data cleared. Login accounts retained.");window.location.reload();
  }catch(e){setBackup(null);setConfirmation("");toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 return <Card className="p-5 space-y-4"><h2 className="text-xl font-semibold">School data management</h2><p className="text-sm text-muted-foreground">Download a private logical JSON backup of all school records, including inactive records and saved schedules. Authentication accounts, passwords and hosting secrets are excluded. Restore is not available in the website yet; keep a separate database backup for disaster recovery.</p>
 <Button variant="outline" disabled={busy} onClick={exportBackup}>Download school backup</Button>
 <div className="border border-destructive/40 rounded p-4 space-y-3"><h3 className="font-semibold text-destructive">Reset school data</h3><p className="text-sm">Stop any timetable generation before resetting. Both options permanently delete schedule history. A fresh backup download and exact confirmation are required.</p>
 <label className="block text-sm"><input type="radio" name="reset-scope" checked={scope==="schedules"} disabled={busy} onChange={()=>{setScope("schedules");setConfirmation("");}}/> Clear schedules only — keep teachers, classes, subjects, curriculum and academic years.</label>
 <label className="block text-sm"><input type="radio" name="reset-scope" checked={scope==="school"} disabled={busy} onChange={()=>{setScope("school");setConfirmation("");}}/> Reset all school data — also remove directories, curriculum and academic years. Keep administrator and staff accounts.</label>
 <p className="text-sm">{backup?"Backup prepared. Confirm that the file is saved privately.":"Download a fresh backup to enable reset."}</p>
 <label className="block text-sm">Type {phrase}<Input value={confirmation} disabled={busy||!backup} onChange={e=>setConfirmation(e.target.value)} autoComplete="off"/></label>
 <Button variant="destructive" disabled={busy||!backup||confirmation!==phrase} onClick={reset}>{busy?"Working…":"Permanently clear selected data"}</Button></div></Card>;
}
