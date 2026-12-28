import assert from "node:assert/strict";
import { assignmentSlots,buildGrid,combinedDuties,groupDescription,reportClasses,reportDates,workloadBuckets,workloadRows } from "../src/lib/schedule-views.ts";
export const date1="2026-12-31",date2="2027-01-01",holiday="2026-12-27";
const a=(activity,kind,date,teacher,start,end,groups,subject=null,period_count=0,mode=undefined)=>({activity,kind,date,teacher,start,end,groups,subject,period_count,mode});
export const fixture={
 status:"FEASIBLE",
 teacher_labels:{t1:"T1 — Teacher One",t2:"T2 — Teacher Two",t3:"T3 — Teacher Three",t4:"T4 — No Assignments"},
 group_labels:{g1:"VI-A boys",g2:"VI-A girls",g3:"VI-B boys",g4:"VI-B girls",g5:"XI-SCI batch A",g6:"XI-SCI batch B"},
 subject_labels:{s1:"Maths",s2:"Computer",s3:"Chemistry",s4:"Physics"},
 activity_labels:{h1:"Aravali"},
 report_metadata:{
  calendar:[{id:holiday,holiday_duty:true},{id:"2026-12-30",teaching:false},{id:date1,teaching:true},{id:date2,teaching:true}],
  groups:[{id:"g1",class_id:"c1",band:"junior"},{id:"g2",class_id:"c1",band:"junior"},{id:"g3",class_id:"c2",band:"junior"},{id:"g4",class_id:"c2",band:"junior"},{id:"g5",class_id:"c3",band:"senior"},{id:"g6",class_id:"c3",band:"senior"}],
  classes:[{id:"c2",name:"VI-B",display_order:2},{id:"c1",name:"VI-A",display_order:1},{id:"c3",name:"XI-SCI",display_order:3}],
  teachers:[{id:"t1",code:"T1",full_name:"Teacher One",designation:"TGT-Maths"},{id:"t2",code:"T2",full_name:"Teacher Two",designation:"PGT-Computer"},{id:"t3",code:"T3",full_name:"Teacher Three",designation:"PGT-Chemistry"},{id:"t4",code:"T4",full_name:"No Assignments"}],
  periods:{junior:[[460,500],[540,580],[580,620],[620,655],[655,690],[700,740],[740,780],[780,820]],senior:[[460,500],[500,540],[580,620],[620,655],[655,690],[700,740],[740,780],[780,820]]}
 },
 assignments:[
  a("combined","class",date1,"t1",460,500,["g1","g2","g3","g4"],"s1",1),
  a("double","class",date1,"t2",580,655,["g5"],"s2",2),
  a("parallel","class",date1,"t3",580,620,["g6"],"s3",1),
  a("junior-p2","class",date2,"t1",540,580,["g1","g2"],"s1",1),
  a("senior-p2","class",date2,"t1",500,540,["g5","g6"],"s4",1),
  a("rem","remedial",date1,"t1",915,960,["g1","g2"],"s1",0,"teach"),
  a("study","remedial",date1,"t2",960,1005,["g1","g2"],null,0,"supervise"),
  a("eve1","evening",date2,"t2",1110,1185,["g1","g3"]),
  a("mod","mod",date1,"t3",0,1440,[]),
  a("h1","holiday_duty",holiday,"t3",630,750,[]),
 ],
 weekly_off:[{teacher:"t3",duty_date:holiday,date:date2}],
};
const r=fixture;
assert.deepEqual(reportClasses(r).map(c=>c.name),["VI-A","VI-B","XI-SCI"]);
assert.deepEqual(reportDates(r),[holiday,"2026-12-30",date1,date2]);
assert.equal(groupDescription(r,["g1","g2","g3","g4"]),"VI-A, VI-B");
const double=r.assignments.find(a=>a.activity==="double");
assert.deepEqual(assignmentSlots(r,double).map(s=>s.key),["580:620","620:655"]);
const classGrid=buildGrid(r,"class","c3");
const first=classGrid.rows[0];
assert.equal(classGrid.rows.length,2);
assert(classGrid.columns.some(c=>c.gap&&c.label.includes("11:30")));
const p3=first.cells[classGrid.columns.findIndex(c=>c.key==="580:620")];
assert(p3.includes("Computer (T2)")&&p3.includes("Chemistry (T3)")&&p3.includes("batch A")&&p3.includes("batch B"));
assert(first.cells[classGrid.columns.findIndex(c=>c.key==="620:655")].includes("Computer (T2)"));
const classA=buildGrid(r,"class","c1");
assert(classA.rows[0].cells[0].includes("Maths (T1)"));
assert(classA.rows[0].cells.at(-2).includes("15:15–16:00")&&classA.rows[0].cells.at(-2).includes("Supervised study"));
const teacher=buildGrid(r,"teacher","t1");
assert(teacher.rows.find(x=>x.key===date1).cells[0].includes("VI-A, VI-B"));
const t2=teacher.rows.find(x=>x.key===date2);
assert(t2.cells[teacher.columns.findIndex(c=>c.key==="500:540")].includes("Physics"));
assert(t2.cells[teacher.columns.findIndex(c=>c.key==="540:580")].includes("Maths"));
const dayGrid=buildGrid(r,"day",date2);
assert(dayGrid.rows.find(row=>row.key==="t3").cells.at(-1).includes("Weekly off"));
assert(dayGrid.rows.some(row=>row.key==="t4"));
const duties=combinedDuties(r);
assert.equal(duties.find(d=>d.date===holiday).holiday.length,1);
assert.equal(duties.find(d=>d.date===date2).off[0].teacher,"t3");
assert.equal(duties.find(d=>d.date===date2).evening.length,1);
const horizon=workloadRows(r);
assert.equal(horizon.find(row=>row.id==="t1").counts.class,3);
assert.equal(horizon.find(row=>row.id==="t2").counts.class,2);
assert.equal(horizon.find(row=>row.id==="t4").counts.class,0);
assert.equal(workloadRows(r,"month","2026-12").find(row=>row.id==="t3").counts.holiday_duty,1);
assert.equal(workloadRows(r,"month","2027-01").find(row=>row.id==="t3").counts.weekly_off,1);
assert.deepEqual(workloadBuckets(r,"week").map(b=>b.id),["2026-12-27"]);
assert.equal(workloadRows(r,"month","2027-01").find(row=>row.id==="t1").counts.class,2);
const old=structuredClone(r); delete old.report_metadata;
assert.equal(reportClasses(old).length,6);
assert.deepEqual(assignmentSlots(old,double).map(s=>s.key),["580:655"]);
assert(buildGrid(old,"class","g5").note.includes("Older saved version"));
assert.equal(workloadRows(old).find(row=>row.id==="t2").counts.class,2);
console.log("PASS: historical metadata, split/combined classes, practical blocks, exact clock times, duty and off views, date-scoped workload, old-version fallback");
const {sessionGrid,reportingWeeks,teacherIds}=await import("../src/lib/schedule-views.ts");
for(const kind of ["remedial","evening"]){
 const dates=[date1,date2], matrix=sessionGrid(r,kind,dates);
 for(const c of reportClasses(r)){
  const g=buildGrid(r,"class",c.id);
  for(const [i,d] of dates.entries())assert.equal(matrix.rows.find(x=>x.key===c.id).cells[i],g.rows.find(x=>x.key===d).cells[g.columns.findIndex(x=>x.key===kind)]);
 }
}
assert.equal(reportingWeeks(r).length,1);
const roster=structuredClone(r);roster.report_metadata.teachers.find(x=>x.id==="t3").serial_no=1;
assert.equal(teacherIds(roster)[0],"t3");
console.log("PASS: class grid and separate study matrices use identical cells; imported staff order");
