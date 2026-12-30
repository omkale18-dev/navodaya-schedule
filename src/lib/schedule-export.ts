// Dated school report export. Uses the app's existing ExcelJS dependency.
// The workbook is a printed/read-only schedule projection, never an input to the solver.
import ExcelJS from "exceljs";
import type { SolveResult, Assignment } from "./schedule-plan.ts";
import { clock } from "./schedule-plan.ts";
import { assignmentLabel, buildGrid, combinedDuties, dayName, designation, groupDescription,
  coverRows, orderedAssignments, reportingWeeks, sessionGrid, reportClasses, reportDates, subjectName, teacherCode, teacherIds, teacherName,
  timeLabel, weeklyOffRows, dutyMonthLabel, workloadBuckets, workloadKinds, workloadRows, type ReportGrid, type WorkloadScope } from "./schedule-views.ts";

export type ExportContext = {start:string;end:string;status:string;yearLabel?:string;recurring?:boolean;planningMonth?:string};
type Value = string|number|Date|null;
const school = "PM SHRI SCHOOL JAWAHAR NAVODAYA VIDYALAYA, SATARA";
const palette={ink:"FF233B50",header:"FFE4EDF3",line:"FFBCCCD6",stripe:"FFF5F8FA",break:"FFF1F2F4"};
const font = {name:"Calibri",size:10,color:{argb:palette.ink}};
const date = (d:string)=>new Date(d+"T00:00:00Z");
const widthsFor=(labels:string[]):number[]=>labels.map((_,i)=>i===0?22:17);
function rowStyle(row:ExcelJS.Row,values:Value[],widths:number[],header=false) {
  let maxLines=1;
  values.forEach((value,i)=>{
    const c=row.getCell(i+1);
    c.font={...font,bold:header};c.alignment={vertical:"middle",horizontal:header?"center":typeof value==="number"?"right":"left",wrapText:true};
    c.border={bottom:{style:"hair",color:{argb:palette.line}}};
    if(header)c.fill={type:"pattern",pattern:"solid",fgColor:{argb:palette.header}};
    else if(row.number%2===0)c.fill={type:"pattern",pattern:"solid",fgColor:{argb:palette.stripe}};
    if(value instanceof Date)c.numFmt="dd-mmm-yyyy";
    if(typeof value==="string"){
      const width=Math.max(6,Math.floor((widths[i]??17)*0.9));
      maxLines=Math.max(maxLines,value.split("\n").reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/width)),0));
    }
  });
  row.height=Math.min(409,Math.max(header?24:18,maxLines*12+5));
}
function mergedText(ws:ExcelJS.Worksheet,row:number,cols:number,text:string,size=11,bold=false) {
  if(cols>1)ws.mergeCells(row,1,row,cols);
  const cell=ws.getCell(row,1);cell.value=text;cell.font={...font,size,bold};cell.alignment={horizontal:"left",vertical:"middle",wrapText:true};
  ws.getRow(row).height=Math.max(20,size+9);
}
function baseSheet(wb:ExcelJS.Workbook,name:string,title:string,ctx:ExportContext,widths:number[],wide=false) {
  const ws=wb.addWorksheet(name,{
    pageSetup:{paperSize:(wide||widths.reduce((n,w)=>n+w,0)>155?8:9) as NonNullable<ExcelJS.Worksheet["pageSetup"]["paperSize"]>,orientation:wide||widths.reduce((n,w)=>n+w,0)>105?"landscape":"portrait",fitToPage:true,fitToWidth:1,fitToHeight:0,
      margins:{left:0.25,right:0.25,top:0.35,bottom:0.35,header:0.15,footer:0.15}},
    views:[{showGridLines:false,state:"frozen",ySplit:4,xSplit:0}],
  });
  widths.forEach((w,i)=>{ws.getColumn(i+1).width=w;});
  mergedText(ws,1,widths.length,school,14,true);
  mergedText(ws,2,widths.length,title,12,true);
  mergedText(ws,3,widths.length,ctx.status.toUpperCase()+"  |  "+(ctx.recurring?"Recurring Monday–Saturday":(ctx.planningMonth?ctx.planningMonth+" | Full duty weeks: ":"")+ctx.start+" to "+ctx.end)+(ctx.yearLabel?"  |  Academic year "+ctx.yearLabel:""),10);
  ws.headerFooter.oddFooter="&L"+ctx.status.toUpperCase()+" · "+name+"&RPage &P of &N";
  ws.pageSetup.horizontalCentered=true;
  ws.pageSetup.printTitlesRow="1:4";
  return ws;
}
function addRow(ws:ExcelJS.Worksheet,values:Value[],widths:number[],header=false) {
  const row=ws.addRow(values);rowStyle(row,values,widths,header);return row;
}
function finish(ws:ExcelJS.Worksheet,n:number) {
  ws.pageSetup.printArea="A1:"+ws.getColumn(n).letter+ws.rowCount;
}
function tableSheet(wb:ExcelJS.Workbook, name:string,title:string,ctx:ExportContext,headers:string[],rows:Value[][],widths:number[],options:{signature?:boolean;timeColumns?:number[];emptyMessage?:string}={}) {
  const ws=baseSheet(wb,name,title,ctx,widths);
  addRow(ws,headers,widths,true);
  for(const values of rows){
    const row=addRow(ws,values,widths);
    for(const index of options.timeColumns??[])if(typeof values[index-1]==="number")row.getCell(index).numFmt="hh:mm";
  }
  if(!rows.length){mergedText(ws,5,headers.length,options.emptyMessage??"No assignments in this planning horizon.",10);}
  else ws.autoFilter={from:{row:4,column:1},to:{row:4+rows.length,column:headers.length}};
  if(options.signature){ws.addRow([]);const row=ws.addRow(["Prepared by","","","","Approved by"]);row.height=28;row.font={...font,bold:true};}
  finish(ws,headers.length);return ws;
}
function gridSheet(wb:ExcelJS.Workbook,name:string,title:string,ctx:ExportContext,grids:ReportGrid[],sharedColumns:boolean) {
  const widest=grids.reduce((best,g)=>g.columns.length>best.columns.length?g:best,grids[0]??{columns:[],rows:[],title:"",rowLabel:"Date"});
  const widths=widthsFor([widest.rowLabel,...widest.columns.map(c=>c.label)]);
  widths[0]=name==="Day-wise TT"?31:22;
  if(name==="Remedial"||name==="Evening Study")widths.fill(30,1);
  widest.columns.forEach((c,i)=>{if(c.key==="remedial"||c.key==="evening"||c.key==="duties")widths[i+1]=26;else if(c.gap)widths[i+1]=12;});
  const ws=baseSheet(wb,name,title,ctx,widths,true);
  // Excel's Fit-to-page mode may ignore manual page breaks. Fixed scale on A3
  // landscape keeps class/teacher sections separate and avoids shrinking a
  // complete day staff grid into a single unreadable page.
  const estimatedWidth=widths.reduce((sum,w)=>sum+w*5.25+4,0);
  ws.pageSetup.fitToPage=false;
  ws.pageSetup.scale=Math.min(100,Math.floor(1145/estimatedWidth*100));
  ws.views=[{showGridLines:false,state:"frozen",ySplit:sharedColumns?4:3,xSplit:1}];
  ws.pageSetup.printTitlesRow=sharedColumns?"1:4":"1:3";
  if(sharedColumns)addRow(ws,[widest.rowLabel,...widest.columns.map(c=>c.label)],widths,true);
  const pages=grids.flatMap(g=>name==="Day-wise TT"&&g.rows.length>14
    ?Array.from({length:Math.ceil(g.rows.length/14)},(_,i)=>({...g,title:g.title+" · staff "+(i*14+1)+"–"+Math.min(g.rows.length,(i+1)*14),rows:g.rows.slice(i*14,(i+1)*14)}))
    :[g]);
  for(const [idx,g] of pages.entries()){
    if(idx>0){ws.getRow(ws.rowCount).addPageBreak();}
    const titleRow=ws.rowCount+1;mergedText(ws,titleRow,widths.length,g.title,12,true);
    if(g.note)mergedText(ws,ws.rowCount+1,widths.length,g.note,10);
    if(!sharedColumns)addRow(ws,[g.rowLabel,...g.columns.map(c=>c.label)],widths,true);
    for(const data of g.rows){
      const row=addRow(ws,[data.label+(data.detail?"\n"+data.detail:""),...data.cells],widths);
      g.columns.forEach((c,i)=>{
        if(c.gap){row.getCell(i+2).fill={type:"pattern",pattern:"solid",fgColor:{argb:palette.break}};}
        else if(data.cells[i])row.getCell(i+2).alignment={vertical:"middle",horizontal:"center",wrapText:true};
      });
    }
    if(name==="Class TT"){ws.addRow([]);const row=ws.addRow(["Class Teacher","","","Vice Principal","","","Principal"]);row.font={...font,bold:true};row.height=26;}
  }
  if(!grids.length)mergedText(ws,ws.rowCount+1,widths.length,"No timetable assignments in this horizon.",10);
  finish(ws,widths.length);return ws;
}
export function buildScheduleWorkbook(r:SolveResult,ctx:ExportContext) {
  ctx={...ctx,recurring:r.schedule_kind==="routine"||(r.schedule_kind!=="operations"&&ctx.recurring),planningMonth:r.operations_month};
  const dated=r.schedule_kind==="operations";
  const wb=new ExcelJS.Workbook();
  wb.creator="JNV Satara Schedule Management";
  const dates=reportDates(r), teachers=teacherIds(r), classes=reportClasses(r);
  const reportDate=(d:string)=>ctx.recurring?dayName(d):date(d);
  const weeks=reportingWeeks(r);
  const weekGrids=(grids:ReportGrid[])=>grids.flatMap(g=>weeks.map(w=>({...g,title:g.title+(weeks.length>1?" · "+w.label:""),rows:g.rows.filter(row=>w.dates.includes(row.key))})));
  if(!dated){
  gridSheet(wb,"Class TT","CLASS-WISE TIME TABLE",ctx,weekGrids(classes.map(c=>buildGrid(r,"class",c.id,true))),false);
  gridSheet(wb,"Teacher TT","TEACHER-WISE TIME TABLE",ctx,weekGrids(teachers.map(t=>buildGrid(r,"teacher",t,true))),true);
  gridSheet(wb,"Day-wise TT","DAY-WISE STAFF TIME TABLE",ctx,dates.map(d=>buildGrid(r,"day",d,true)),true);
  for(const [kind,name,title] of [["remedial","Remedial","REMEDIAL TEACHING / SUPERVISED STUDY"],["evening","Evening Study","EVENING STUDY SUPERVISION"]] as const){
    const grids=weeks.flatMap(w=>{
      const g=sessionGrid(r,kind,w.dates.filter(d=>r.report_metadata?.calendar.find(c=>c.id===d)?.teaching!==false));
      return Array.from({length:Math.ceil(g.rows.length/7)},(_,i)=>({...g,title:w.label+" · classes "+(i*7+1)+"–"+Math.min(g.rows.length,(i+1)*7),rows:g.rows.slice(i*7,(i+1)*7)}));
    });
    gridSheet(wb,name,title,ctx,grids,false);
  }
  }
  const daily=combinedDuties(r);
  if(!ctx.recurring){
  const dutyMessage=ctx.recurring?"Regular timetable only. Generate a dated duty plan for MOD, holiday duties, weekly offs and cover.":"No assignments in this planning horizon.";
  const modRows:Value[][]=[];
  for(const d of daily){
    for(const a of d.mod)modRows.push([modRows.length+1,reportDate(d.date),dayName(d.date),teacherName(r,a.teacher),designation(r,a.teacher),""]);
    if(d.holiday.length)modRows.push([modRows.length+1,reportDate(d.date),dayName(d.date),"Group MOD (see Holiday Duty)","",""]);
  }
  tableSheet(wb,"MOD Duty","MOD DUTY REGISTER",ctx,["Sr. no.","Date","Day","Name of MOD teacher","Designation","Sign"],modRows,[9,17,11,38,24,14],{signature:true,emptyMessage:dutyMessage});
  const holiday=orderedAssignments(r,r.assignments.filter(a=>a.kind==="holiday_duty"));
  const offFor=(a:Assignment)=>r.weekly_off.find(o=>o.teacher===a.teacher&&o.duty_date===a.date);
  tableSheet(wb,"Holiday Duty","HOLIDAY GROUP DUTY REGISTER",ctx,["Sr. no.","Duty date","Day","Teacher","Designation","House / role","Duty time","Class / group","Compensatory off","Sign"],
    holiday.map((a,i)=>[i+1,reportDate(a.date),dayName(a.date),teacherName(r,a.teacher),designation(r,a.teacher),assignmentLabel(r,a),timeLabel(a),a.groups.length?groupDescription(r,a.groups):"Not specified",offFor(a)?reportDate(offFor(a)!.date):"Not allocated",""]),
    [9,16,10,33,22,20,18,25,18,12],{signature:true,emptyMessage:dutyMessage});
  const offs=weeklyOffRows(r);
  tableSheet(wb,"Weekly Off","COMPENSATORY WEEKLY OFF REGISTER",ctx,["Sr. no.","Off date","Day","Teacher","Designation","Holiday duty date","House / role","Sign","Supervision class / group","Duty time","Covered sessions"],
    offs.map(({off:o,house,supervision,dutyTime,covered},i)=>[i+1,reportDate(o.date),dayName(o.date),teacherName(r,o.teacher),designation(r,o.teacher),reportDate(o.duty_date),house,"",supervision,dutyTime,covered]),
    [9,17,11,30,20,19,20,12,27,17,13],{signature:true,emptyMessage:dutyMessage});
  tableSheet(wb,"Combined Duty","ALL SCHEDULED DUTIES",ctx,["Sr. no.","Date","Day","MOD","Holiday group duty","Weekly off",...(r.operations_month?["Month scope"]:[])],
    daily.map((d,i)=>[i+1,reportDate(d.date),dayName(d.date),d.mod.map(a=>teacherCode(r,a.teacher)).join(", ")|| (d.holiday.length?"Group MOD":""),d.holiday.map(a=>assignmentLabel(r,a)+": "+teacherCode(r,a.teacher)).join("\n"),
      d.off.map(o=>teacherCode(r,o.teacher)).join(", "),...(r.operations_month?[dutyMonthLabel(r,d.date)||"Selected month"]:[])]),
    [9,16,11,20,33,25,...(r.operations_month?[19]:[])],{signature:true});
  tableSheet(wb,"Substitutions","DATED TEACHER COVER REGISTER",ctx,["Date","Time","Class / group","Activity","Subject / mode","Original teacher","Replacement teacher","Reason","Duty date","Sign"],
    coverRows(r).map(({assignment:a,original,replacement,reason,dutyDate})=>[reportDate(a.date),timeLabel(a),groupDescription(r,a.groups),assignmentLabel(r,a),subjectName(r,a),teacherName(r,original),teacherName(r,replacement),reason,dutyDate?date(dutyDate):null,""]),
    [16,17,30,20,20,30,30,26,16,12],{emptyMessage:ctx.recurring?dutyMessage:"No changed sessions recorded."});
  }
  const workload:Value[][]=[];
  for(const scope of (ctx.recurring?["horizon"]:["horizon","week","month"]) as WorkloadScope[])for(const bucket of workloadBuckets(r,scope))for(const row of workloadRows(r,scope,bucket.id)){
    workload.push([scope==="horizon"?"Horizon total":scope==="week"?"Weekly":"Monthly",bucket.label,teacherName(r,row.id),designation(r,row.id),...workloadKinds.map(k=>row.counts[k]),row.assignedMinutes,row.peakDailyMinutes]);
  }
  tableSheet(wb,"Workload",ctx.recurring?"REGULAR WEEKLY WORKLOAD":"WORKLOAD (ONLY DATES IN THIS VERSION)",ctx,["Scope","Period","Teacher","Designation","Class periods","Remedial sessions","Evening sessions","MOD duties","Holiday duties","Weekly offs","Assigned minutes","Peak daily minutes"],workload,[17,23,33,22,16,16,16,14,14,14,18,18]);
  // Exact audit rows remain available even when a block appears in multiple
  // visual period cells. This is the source for checking assignment counts.
  tableSheet(wb,"Assignments",dated?"DATED DUTIES AND CHANGED ASSIGNMENTS":"ASSIGNMENT DETAILS",ctx,[ctx.recurring?"Day":"Date","Start","End","Activity","Student groups","Subject / mode","Teacher","Academic periods","Cover for"],
    orderedAssignments(r,dated?r.assignments.filter(a=>a.kind==="mod"||a.kind==="holiday_duty"||!!a.replaced_teacher):r.assignments).map(a=>[reportDate(a.date),a.kind==="mod"?null:a.start/1440,a.kind==="mod"?null:a.end/1440,assignmentLabel(r,a),groupDescription(r,a.groups),subjectName(r,a),teacherName(r,a.teacher),a.period_count,a.replaced_teacher?teacherName(r,a.replaced_teacher):""]),
    [16,10,10,22,49,26,33,15,33],{timeColumns:[2,3]});
  return wb;
}
