import { friendlyError } from "@/lib/friendly-error";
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
   setBackup(data);toast.success("Backup downloaded. Keep it private.");
  }catch(e){toast.error(friendlyError(e));}finally{setBusy(false);}
 }
 async function reset(){
  if(!backup||confirmation!==phrase||busy)return;
  if(!window.confirm("Delete these records? This cannot be undone here."))return;
  setBusy(true);
  try{
   const {error}=await supabase.rpc("reset_school_data",{p_scope:scope,p_confirmation:confirmation,p_backup:backup});if(error)throw Error(error.message);
   setBackup(null);setConfirmation("");await qc.invalidateQueries();toast.success("Data deleted. Login accounts kept.");window.location.reload();
  }catch(e){setBackup(null);setConfirmation("");toast.error(friendlyError(e));}finally{setBusy(false);}
 }
 return <Card className="p-5 space-y-4"><h2 className="text-xl font-semibold">School data management</h2><p className="text-sm text-muted-foreground">Download a copy of school data and timetables. Login accounts are not included. Keep it private. Keep a separate database backup; restore is not available here.</p>
 <Button variant="outline" disabled={busy} onClick={exportBackup}>Download school backup</Button>
 <div className="border border-destructive/40 rounded p-4 space-y-3"><h3 className="font-semibold text-destructive">Reset school data</h3><p className="text-sm">Stop timetable generation. Download a fresh backup before deleting data. Both options permanently delete timetable history.</p>
 <label className="block text-sm"><input type="radio" name="reset-scope" checked={scope==="schedules"} disabled={busy} onChange={()=>{setScope("schedules");setConfirmation("");}}/> Delete timetables only. Keep school records.</label>
 <label className="block text-sm"><input type="radio" name="reset-scope" checked={scope==="school"} disabled={busy} onChange={()=>{setScope("school");setConfirmation("");}}/> Delete all school data, including academic years. Keep login accounts.</label>
 <p className="text-sm">{backup?"Backup ready. Keep the file private.":"Download a fresh backup first."}</p>
 <label className="block text-sm">Type {phrase}<Input value={confirmation} disabled={busy||!backup} onChange={e=>setConfirmation(e.target.value)} autoComplete="off"/></label>
 <Button variant="destructive" disabled={busy||!backup||confirmation!==phrase} onClick={reset}>{busy?"Working…":"Delete selected data"}</Button></div></Card>;
}
