// Canonical school workbook. No historical timetable or school-specific names required.
import ExcelJS from "exceljs";
import type { SchoolImportDraft, ImportMapping } from "./excel-import";
import type { DailyPattern } from "./historical-import";
const names=["Teachers","Classes","Subjects","Curriculum"] as const;
type Section=typeof names[number];
const headers={
 Teachers:["Teacher Code","Full Name","Designation","Category","Subjects","Max Academic","Max Remedial","Max Evening"],
 Classes:["Class","Group","Stream","Class Teacher Code"],
 Subjects:["Subject","Type"],
 Curriculum:["Class","Subject","Periods Per Week","Teacher Code","Parallel Group","Daily","Reference Period"]
};
export type StandardDraft=SchoolImportDraft & {replace_curriculum:boolean; mappings:(ImportMapping & {source_code:string;daily_pattern?:DailyPattern})[]};
const text=(v:unknown)=>String(v??"").trim();
export function standardWorkbook(sample=false){
 const wb=new ExcelJS.Workbook();
 const guide=wb.addWorksheet("Instructions");
 guide.addRows([
 ["CAMPUSORA SCHOOL SETUP — VERSION 1"],
 ["Fill the four data sheets. Keep their names and headers unchanged."],
 ["For a full curriculum import include all teachers, classes, subjects and all curriculum rows for each listed class."],
 ["Directory-only import: fill Teachers, Classes or Subjects without Curriculum rows; existing matching records are updated."],
 ["Teacher category: TGT, PGT, Special, Admin. Subjects: separate multiple qualifications with semicolons."],
 ["Class: VI-A through XII-B, or XI-SCI / XI-COM / XII-SCI / XII-COM; Group: Junior (VI–VIII), Middle (IX–X), Senior (XI–XII)."],
 ["Subject Type: Core or Special. Parallel electives: use the same group name with equal periods for each subject."],
 ["PHY/CHEM is reserved for the existing rotating Physics/Chemistry practical pattern (multiples of four paired periods)."],
 ["Daily: YES or NO; YES requires at least six periods. Reference Period (1–8) is optional and only for daily lessons."],
 ["No dates required. Review bell times, student groups, gender, duty eligibility and workload in Generate."],
 ["Sample rows are illustrative only, not a complete or necessarily feasible school timetable. Remove them before real import."]
 ]);
 guide.getColumn(1).width=115;
 guide.eachRow(row=>{row.getCell(1).alignment={wrapText:true,vertical:"middle"};row.height=32;});
 const rows:Record<Section,(string|number)[][]>={
 Teachers:[["T01","Example Teacher A","TGT-Maths","TGT","Mathematics",36,5,4],["T02","Example Teacher B","TGT-English","TGT","English",36,5,4]],
 Classes:[["VI-A","Junior","General","T01"]],
 Subjects:[["Mathematics","Core"],["English","Core"]],
 Curriculum:[["VI-A","Mathematics",6,"T01","","YES",1],["VI-A","English",6,"T02","","YES",2]]
 };
 for(const name of names){
  const sheet=wb.addWorksheet(name,{views:[{state:"frozen",ySplit:1}]});
  sheet.addRow(headers[name]);if(sample)sheet.addRows(rows[name]);
  sheet.columns.forEach((c,i)=>{c.width=Math.max(18,headers[name][i].length+3,name==="Teachers"&&[1,4].includes(i)?32:0);});
  sheet.getRow(1).eachCell(c=>{c.font={bold:true,color:{argb:"FFFFFFFF"}};c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF233B50"}};});
 }
 return wb;
}
export async function readStandardImport(files:File[]):Promise<StandardDraft|null>{
 const tables=new Map<Section,string[][]>();let standard=false,legacy=false,marked=false;const invalid:string[]=[];
 for(const file of files){
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(await file.arrayBuffer());
  if(wb.getWorksheet("Instructions")?.getCell("A1").text.includes("CAMPUSORA SCHOOL SETUP"))marked=true;
  for(const ws of wb.worksheets){
   const name=names.find(n=>n.toLowerCase()===ws.name.trim().toLowerCase());
   if(/^(CLASS TT|SH[O]RT CUT NAMES OF STAFF|SHOT CUT NAMES OF STAFF)$/i.test(ws.name.trim()))legacy=true;
   if(!name)continue;
   const expected=headers[name];
   if(!expected.every((h,i)=>ws.getCell(1,i+1).text.trim().toLowerCase()===h.toLowerCase())){invalid.push(name);continue;}
   standard=true;if(tables.has(name))throw Error("Duplicate standard sheet: "+name);
   const rows:string[][]=[];
   ws.eachRow((row,i)=>{
    if(i===1)return;
    if(row.values && Array.isArray(row.values)&&row.values.slice(expected.length+1).some(v=>text(v)))throw Error(name+" row "+i+": unexpected extra columns.");
    const values=expected.map((_,j)=>{const c=row.getCell(j+1);if(c.formula)throw Error(name+" row "+i+": use values, not formulas.");return c.text.trim();});
    if(values.some(Boolean))rows.push(values);
   });tables.set(name,rows);
  }
 }
 if((standard||marked)&&invalid.length)throw Error("Invalid standard sheet headers: "+invalid.join(", "));
 if(marked&&!standard)throw Error("No valid standard data sheets.");
 if(!standard)return null;
 if(legacy)throw Error("Import standard and historical workbooks separately.");
 const required=(v:string,label:string)=>{if(!v)throw Error(label+" is required.");return v;};
 const integer=(v:string,label:string,min:number,max:number)=>{if(!/^\d+$/.test(v)||Number(v)<min||Number(v)>max)throw Error(label+" must be an integer "+min+"–"+max);return Number(v);};
 const choice=<T extends string>(v:string,options:readonly T[],label:string):T=>{const found=options.find(x=>x.toLowerCase()===v.toLowerCase());if(!found)throw Error(label+": choose "+options.join(", "));return found;};
 const teachers=(tables.get("Teachers")??[]).map((r,i)=>({code:required(r[0],"Teacher code").toUpperCase(),full_name:required(r[1],"Teacher name"),designation:required(r[2],"Designation"),category:choice(r[3],["TGT","PGT","Special","Admin"] as const,"Category"),subject:required(r[4],"Teacher subjects"),max_main_periods:integer(r[5],"Academic limit",0,36),max_remedial:integer(r[6],"Remedial limit",0,30),max_evening:integer(r[7],"Evening limit",0,30),serial_no:i+1,is_active:true}));
 const grades=["VI","VII","VIII","IX","X","XI","XII"];
 const classes=(tables.get("Classes")??[]).map(r=>{
  const name=r[0].toUpperCase();const match=name.match(/^(VI|VII|VIII|IX|X|XI|XII)(?:-(A|B|SCI|COM))?$/);
  if(!match)throw Error("Invalid class: "+name);
  const g=grades.indexOf(match[1]);const group_type=choice(r[1],["Junior","Middle","Senior"] as const,"Class group");
  if(group_type!==(g<3?"Junior":g<5?"Middle":"Senior"))throw Error("Class group does not match grade: "+name);
  return {name,group_type,stream:required(r[2],"Stream"),display_order:g*3+(match[2]==="B"||match[2]==="COM"?1:0),class_teacher_code:r[3].toUpperCase()||null};
 });
 const subjects=(tables.get("Subjects")??[]).map(r=>({name:required(r[0],"Subject name"),subject_type:choice(r[1],["Core","Special"] as const,"Subject type"),is_parallel:false,applicable_groups:["Junior","Middle","Senior"]}));
 const mappings=(tables.get("Curriculum")??[]).map(r=>{
  const periods=integer(r[2],"Weekly periods",1,48),daily=choice(r[5]||"NO",["YES","NO"] as const,"Daily");
  if(daily==="YES"&&periods<6)throw Error("Daily subject requires six or more periods.");
  if(r[6]&&daily!=="YES")throw Error("Reference period requires Daily YES.");
  const code=required(r[3],"Curriculum teacher code").toUpperCase();
  const parallel_group=r[4].toUpperCase();
  if(parallel_group==="PHY/CHEM"&&(!["Physics","Chemistry"].includes(r[1])||periods%4!==0||daily==="YES"))throw Error("PHY/CHEM requires Physics/Chemistry, multiples of four paired periods, no daily rule.");
  return {class_name:r[0].toUpperCase(),subject_name:required(r[1],"Curriculum subject"),teacher_code:code,source_code:code,parallel_group,periods_per_week:periods,...(daily==="YES"?{daily_pattern:{days:6,...(r[6]?{reference_period:integer(r[6],"Reference period",1,8)}:{})}}:{})};
 });
 const warnings=["Review all imported workload limits, curriculum and qualifications. Bell times, student groups, residential roles and duty eligibility are reviewed in Generate.","A partial directory import updates matching records. A curriculum import replaces all curriculum for listed classes; saved schedules are retained."];
 const d:StandardDraft={teachers,classes,subjects,mappings,warnings,replace_curriculum:mappings.length>0};
 const errors=standardErrors(d);if(errors.length)throw Error(errors.join("; "));return d;
}
export function standardErrors(d:StandardDraft){
 const errors:string[]=[];
 for(const [label,keys] of [["teacher",d.teachers.map(t=>t.code)],["class",d.classes.map(c=>c.name)],["subject",d.subjects.map(s=>s.name)]] as const)
  if(new Set(keys.map(k=>k.toLowerCase())).size!==keys.length)errors.push("Duplicate "+label+" identifier.");
 if(!d.teachers.length&&!d.classes.length&&!d.subjects.length&&!d.mappings.length)errors.push("No school data rows.");
 const codes=new Map(d.teachers.map(t=>[t.code,t]));
 const classes=new Set(d.classes.map(c=>c.name)),subjects=new Set(d.subjects.map(s=>s.name));
 const keys=new Set<string>(),pairs=new Map<string,Map<string,number>>();
 for(const m of d.mappings){
  const k=JSON.stringify([m.class_name,m.subject_name,m.parallel_group]);
  if(keys.has(k))errors.push("Duplicate class/subject/parallel allocation: "+m.class_name+" "+m.subject_name);keys.add(k);
  if(!classes.has(m.class_name)||!subjects.has(m.subject_name)||!codes.has(m.teacher_code!))errors.push("Curriculum references missing class, subject or teacher: "+m.class_name+" "+m.subject_name);
  const teacher=codes.get(m.teacher_code!);
  if(teacher&&!(teacher.subject??"").split(";").some(s=>s.trim().toLowerCase()===m.subject_name.toLowerCase()))errors.push("Teacher "+teacher.code+" has no listed qualification for "+m.subject_name);
  if(m.parallel_group){const pk=m.class_name+"|"+m.parallel_group;const p=pairs.get(pk)??new Map();p.set(m.subject_name,m.periods_per_week);pairs.set(pk,p);}
 }
 for(const [k,p] of pairs)if(p.size<2||new Set(p.values()).size!==1)errors.push("Incomplete/unequal parallel group: "+k);
 if(d.replace_curriculum)for(const c of d.classes)if(!d.mappings.some(m=>m.class_name===c.name))errors.push("Class without curriculum: "+c.name);
 if(d.replace_curriculum)for(const c of d.classes)if(c.class_teacher_code&&!codes.has(c.class_teacher_code))errors.push("Unknown class teacher: "+c.class_teacher_code);
 return [...new Set(errors)];
}
