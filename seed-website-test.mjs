// Navodaya website acceptance helper. Run only from the disposable test checkout.
// It never deletes or updates existing rows. Do not run against the live school database.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root=process.cwd();
const fixture=JSON.parse(readFileSync(resolve(root,'synthetic-school.json'),'utf8'));
const classes=['VI-A','VI-B','VII-A','VII-B','VIII-A','VIII-B','IX-A','IX-B','X-A','X-B','XI-SCI','XI-COM','XII-SCI','XII-COM'];
const classNames=new Map(classes.map((n,i)=>['c'+(i+1),n]));
const subjectNames=new Map(fixture.subjects.map(s=>[s.id,s.name]));
const teacherCode=t=>'UI-'+t.id.toUpperCase();
const teacherRows=fixture.teachers.map(t=>({code:teacherCode(t),full_name:'Synthetic UI Test '+subjectNames.get(t.subjects[0])+' '+t.id.split('-').at(-1),designation:'Synthetic test teacher',category:'TGT',subject:t.subjects.map(s=>subjectNames.get(s)).join('+'),max_main_periods:t.max_main_weekly,max_remedial:t.max_remedial_weekly,max_evening:t.max_evening_weekly,is_active:true}));
const byGroup=new Map(fixture.groups.map(g=>[g.id,g]));
const desired=new Map();
for(const a of fixture.activities.filter(a=>a.kind==='class')){
  const subject=subjectNames.get(a.subject);
  const qualified=fixture.teachers.filter(t=>t.subjects.includes(a.subject));
  for(const id of new Set(a.groups.map(g=>byGroup.get(g).class_id))){
    const name=classNames.get(id),key=name+'|'+subject;
    if(!name||!subject||!qualified.length)throw Error('Unexpected synthetic fixture format');
    desired.set(key,{name,subject,code:teacherCode(qualified[classes.indexOf(name)%qualified.length]),periods_per_week:a.target_count??a.min_count});
  }
}
const expected=[...desired.values()];
const {validatePlan}=await import(pathToFileURL(resolve(root,'src/lib/schedule-plan.ts')).href);
const {preflight}=await import(pathToFileURL(resolve(root,'src/lib/plan-editor.ts')).href);
function makeImported(liveClasses,liveSubjects,liveTeachers,mappings){
  const ids=new Map();
  for(const [id,name] of classNames)ids.set(id,liveClasses.find(c=>c.name===name)?.id);
  for(const s of fixture.subjects)ids.set(s.id,liveSubjects.find(x=>x.name===s.name)?.id);
  for(const t of fixture.teachers)ids.set(t.id,liveTeachers.find(x=>x.code===teacherCode(t))?.id);
  if([...ids.values()].some(x=>!x))throw Error('Missing seeded record');
  // Exact JSON string replacements only; opaque activity and group IDs are unchanged.
  const imported=JSON.parse(JSON.stringify(fixture,(k,v)=>typeof v==='string'&&ids.has(v)?ids.get(v):v));
  const checked=validatePlan(imported,{classes:liveClasses,subjects:liveSubjects,teachers:liveTeachers,mappings});
  const issues=preflight(checked);
  if(issues.length)throw Error('Preflight failed: '+JSON.stringify(issues.slice(0,5)));
  return checked;
}
function mappingRows(cs,ss,ts){return expected.map(m=>({class_id:cs.find(c=>c.name===m.name).id,subject_id:ss.find(s=>s.name===m.subject).id,teacher_id:ts.find(t=>t.code===m.code).id,periods_per_week:m.periods_per_week}));}
if(process.argv.includes('--self-test')){
  const cs=classes.map((name,i)=>({id:randomUUID(),name,group_type:i<6?'Junior':i<10?'Middle':'Senior',display_order:i+1}));
  const ss=fixture.subjects.map(s=>({id:randomUUID(),name:s.name,is_parallel:false}));
  const ts=teacherRows.map(t=>({...t,id:randomUUID()}));
  const ms=mappingRows(cs,ss,ts).map(m=>({...m,id:randomUUID()}));
  const checked=makeImported(cs,ss,ts,ms);
  console.log('PASS: remapped fixture matches schema and preflight', {teachers:checked.teachers.length,classes:cs.length,mappings:ms.length,activities:checked.activities.length});
} else {
  if(fixture.teachers.length!==39||classes.length!==14||fixture.activities.length!==815)throw Error('Use the original synthetic-school.json from Method 1.');
  const env=Object.fromEntries(readFileSync(resolve(root,'.env.local'),'utf8').split(/\r?\n/).filter(l=>/^[A-Za-z_][A-Za-z0-9_]*=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).trim()];}));
  const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key||url!==env.VITE_SUPABASE_URL)throw Error('Check .env.local: matching Supabase URL and server secret required.');
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'||!parsed.hostname.endsWith('.supabase.co'))throw Error('Expected a hosted test Supabase project URL.');
  const ref=parsed.hostname.split('.')[0];
  const rl=createInterface({input:process.stdin,output:process.stdout});
  let answer;try{console.log('Target Supabase project:',ref);console.log('Check this reference against your NEW disposable navodaya-test project in Supabase.');answer=await rl.question(`To seed only this test project, type SEED ${ref}: `);}finally{rl.close();}
  if(answer!==`SEED ${ref}`){console.log('Cancelled. No database changes.');process.exit(0);}
  const {createClient}=await import('@supabase/supabase-js');
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  async function read(table,columns='*'){const {data,error}=await db.from(table).select(columns);if(error)throw Error(`${table}: ${error.message}`);return data;}
  async function insert(table,rows){if(!rows.length)return;const {error}=await db.from(table).insert(rows);if(error)throw Error(`${table}: ${error.message}. Existing successful inserts remain in test database; you can rerun this helper.`);}
  const [cs,ss0,ts0,ms0,versions,years]=await Promise.all([read('classes'),read('subjects'),read('teachers'),read('class_subjects'),read('schedule_versions','id'),read('academic_years')]);
  if(versions.length)throw Error('Refusing to seed a database with saved schedules. Use a fresh test project.');
  if(cs.length!==14||classes.some(n=>!cs.some(c=>c.name===n)))throw Error('Expected the 14 seeded classes in a fresh test database.');
  if(years.filter(y=>y.is_active).length!==1)throw Error('Expected exactly one active academic year.');
  const codes=new Set(teacherRows.map(t=>t.code));
  for(const t of ts0.filter(t=>codes.has(t.code))){const e=teacherRows.find(x=>x.code===t.code);if(Object.keys(e).some(k=>e[k]!==t[k]))throw Error('A synthetic teacher code has conflicting data. No changes made.');}
  const existingClass=new Map(cs.map(c=>[c.id,c.name]));
  const existingSubject=new Map(ss0.map(s=>[s.id,s.name]));
  const existingTeacher=new Map(ts0.map(t=>[t.id,t.code]));
  for(const m of ms0){const e=desired.get(existingClass.get(m.class_id)+'|'+existingSubject.get(m.subject_id));if(!e||existingTeacher.get(m.teacher_id)!==e.code||m.periods_per_week!==e.periods_per_week||m.parallel_teacher_id)throw Error('Existing non-test class mappings detected. No changes made.');}
  const missingSubjects=fixture.subjects.filter(s=>!ss0.some(x=>x.name===s.name)).map(s=>({name:s.name,subject_type:s.demanding?'Core':'Special',is_parallel:false,applicable_groups:['Junior','Middle','Senior']}));
  await insert('subjects',missingSubjects);
  await insert('teachers',teacherRows.filter(t=>!ts0.some(x=>x.code===t.code)));
  const [ss,ts]=await Promise.all([read('subjects'),read('teachers')]);
  const wanted=mappingRows(cs,ss,ts);
  await insert('class_subjects',wanted.filter(m=>!ms0.some(x=>x.class_id===m.class_id&&x.subject_id===m.subject_id)));
  const ms=await read('class_subjects');
  const result=makeImported(cs,ss,ts,ms);
  writeFileSync(resolve(root,'website-test-plan.json'),JSON.stringify(result,null,2));
  console.log(`PASS: ${result.teachers.length} fictional staff, ${cs.length} classes, ${ms.length} mappings; website-test-plan.json created.`);
  console.log('Historical seed rows have not been removed or updated. Only fictional staff are included in the new plan.');
}
