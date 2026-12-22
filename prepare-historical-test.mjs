// Historical acceptance only: reads two local school workbooks and generates
// a reviewed test plan and SQL transaction. Never writes to Supabase itself.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root=process.cwd();
const {makePlan,validatePlan,isDemanding}=await import(pathToFileURL(resolve(root,'src/lib/schedule-plan.ts')).href);
const {splitEntireClass,refreshSmartRemedial,preflight}=await import(pathToFileURL(resolve(root,'src/lib/plan-editor.ts')).href);
const sections=['VI-A','VI-B','VII-A','VII-B','VIII-A','VIII-B','IX-A','IX-B','X-A','X-B','XI-SCI','XI-COM','XII-SCI','XII-COM'];
const marker='historical-ui-test-v1';
const normalize=s=>String(s??'').trim().replace(/\s+/g,' ');
const compact=s=>normalize(s).toUpperCase().replace(/\s/g,'');
const namesMatch=(a,b)=>compact(a).replace(/[^A-Z]/g,'')===compact(b).replace(/[^A-Z]/g,'');
const aliases={ 'SO.SCI.':'Social Science','SOSCI':'Social Science',ENG:'English',MATHS:'Mathematics',HIN:'Hindi',SCI:'Science',MAR:'Marathi',MUSIC:'Music',GERMAN:'German',SUPW:'SUPW',ART:'Art',LIB:'Library',COMP:'Computer','P.E.':'PE',PE:'PE','PE(ALL)':'PE','P.E.(ALL)':'PE','SKILL(HANDICRAFT)':'Handicraft','SKILL(IT)':'Skill/IT',SKILL:'Skill/IT',ECO:'Economics',PHY:'Physics',CHEM:'Chemistry',BIO:'Biology','MAR(LOCAL)':'Marathi (Local)','MAR(MIG)':'Marathi (Migration)','HINDI(LOCAL)':'Hindi (Local)','HIN(MIG)':'Hindi (Migration)','B.S.':'Business Studies','ACC.':'Accountancy',WE:'WE',YOGA:'Yoga' };
const pairKinds={'MATHS/HIN':['Mathematics','Hindi'],'BIO/PE':['Biology','PE'],'PHY/CHEM':['Physics','Chemistry']};
function extract(data){
 const roster=data.roster.filter(r=>Number.isInteger(r[0])&&normalize(r[1])&&normalize(r[2])&&normalize(r[3])).map(r=>({code:compact(r[3]),name:normalize(r[1]),designation:normalize(r[2])}));
 const verified=new Map(roster.map(r=>[r.code,r]));
 if(roster.length!==31||verified.size!==31)throw Error('Expected the reviewed 31-code historical staff sheet. Check workbook.');
 const codes=[...verified.keys(),'HP','PK','FCSA','TGT-HIN'].sort((a,b)=>b.length-a.length);
 const rows=[];const unknown=[];let cls='',occupied=0,paired=0,blank=0;
 const countByClass=new Map();
 for(const row of data.timetable){
   const first=compact(row[0]);if(first.startsWith('CLASS-')){cls=sections.find(n=>n.replace('-','')===first.slice(6));if(!cls)throw Error('Unrecognized class '+first);}
   if(!['MON','TUE','WED','THUS','THU','FRI','SAT'].includes(first))continue;
   if(!cls)throw Error('Timetable row without class');
   for(const col of [1,2,3,4,5,7,8,9]){
     const raw=normalize(row[col]), cell=compact(raw);countByClass.set(cls,(countByClass.get(cls)??0)+1);
     if(!cell){blank++;continue;}occupied++;
     const add=(subject,sourceCode,pair='',side=0)=>{if(!subject)throw Error('Unknown subject '+cls+' '+raw);rows.push({cls,subject,sourceCode,pair,side});if(!verified.has(sourceCode))unknown.push({cls,subject,sourceCode});};
     const m=cell.match(/^(MATHS\/HIN|BIO\/PE|PHY\/CHEM)\(([A-Z-]+)\/([A-Z-]+)\)$/);
     if(m){paired++;pairKinds[m[1]].forEach((s,i)=>add(s,m[i+2],m[1],i));continue;}
     if(/^V\.?P\.?\/(COUNSELOR|COUNSELING)\(PK\)$/.test(cell)){add('Counseling','PK');continue;}
     const code=codes.find(c=>cell.endsWith('('+c+')')||cell.endsWith(c));
     if(!code)throw Error('Unknown teacher reference '+cls+' '+raw);
     let prefix=cell.endsWith('('+code+')')?cell.slice(0,-code.length-2):cell.slice(0,-code.length);
     prefix=prefix.replace(/-$/,''); const subject=prefix==='HC'?(code==='KGK'?'Health Check':code==='BDS'?'Handicraft':null):aliases[prefix];
     add(subject,code);
   }
 }
 if(occupied!==671||paired!==52||blank!==1||rows.length!==723||sections.some(n=>countByClass.get(n)!==48))throw Error('Historical cell counts differ from reference; inspect workbook before use.');
 return {rows,roster,unknown,occupied,paired,blank};
}
const key=(...x)=>JSON.stringify(x);
function prepare(src,live){
 if(live.classes.length!==14||sections.some(n=>!live.classes.some(c=>c.name===n)))throw Error('Expected exactly the original 14 classes.');
 const verified=src.roster.map(r=>{const t=live.teachers.find(t=>t.code===r.code);if(!t||!namesMatch(t.full_name,r.name))throw Error('Import/review historical roster first: '+r.code+' does not match the workbook.');return {...t,rosterDesignation:r.designation};});
 const tmap=new Map(verified.map(t=>[t.code,t]));
 const cmap=new Map(live.classes.map(c=>[c.name,c]));
 const needed=[...new Set(src.rows.map(r=>r.subject))];
 const newSubjects=needed.filter(n=>!live.subjects.some(s=>s.name===n)).map(name=>({id:randomUUID(),name,subject_type:['Handicraft','Skill/IT','Library','German','Yoga','Counseling','WE','Agriculture'].includes(name)||!isDemanding(name)?'Special':'Core',is_parallel:false,applicable_groups:['Junior','Middle','Senior']}));
 const subjects=[...live.subjects,...newSubjects].filter(s=>needed.includes(s.name));
 const smap=new Map(subjects.map(s=>[s.name,s]));
 const mgroup=new Map();
 for(const r of src.rows){const k=key(r.cls,r.subject);if(!mgroup.has(k))mgroup.set(k,[]);mgroup.get(k).push(r);}
 const mappings=[...mgroup.values()].map(rs=>{const r=rs[0],class_id=cmap.get(r.cls).id,subject_id=smap.get(r.subject).id;const counts=new Map();for(const x of rs){const k=key(x.sourceCode,x.pair);if(!counts.has(k))counts.set(k,{teacher_id:tmap.get(x.sourceCode)?.id??null,teacher_code:tmap.has(x.sourceCode)?x.sourceCode:null,source_code:x.sourceCode,parallel_group:x.pair,periods_per_week:0,source:marker});counts.get(k).periods_per_week++;}const allocations=[...counts.values()];const one=new Set(allocations.map(x=>x.teacher_id));return {id:live.mappings.find(m=>m.class_id===class_id&&m.subject_id===subject_id)?.id??randomUUID(),class_id,subject_id,teacher_id:one.size===1?[...one][0]:null,parallel_teacher_id:null,periods_per_week:rs.length,allocations};});
 const master={classes:live.classes,teachers:verified,subjects,mappings};
 const {plan}=makePlan(master,'2026-12-28');
 const pairsByClass=new Map();
 for(const r of src.rows.filter(r=>r.pair)){const list=pairsByClass.get(r.cls)??new Set();list.add(r.pair);pairsByClass.set(r.cls,list);}
 for(const [name,pairs] of pairsByClass){for(const pair of pairs)splitEntireClass(plan,cmap.get(name).id,pairKinds[pair].map((s,i)=>`${pair}=${i+1}`));}
 const lessons=new Map();for(const r of src.rows){const k=key(r.cls,r.subject,r.pair,r.side);if(!lessons.has(k))lessons.set(k,{...r,n:0});lessons.get(k).n++;}
 const dates=plan.calendar.filter(d=>d.teaching).map(d=>d.id);
 plan.activities=plan.activities.filter(a=>a.kind!=='class');
 for(const [i,r] of [...lessons.values()].entries()){
   const cid=cmap.get(r.cls).id;
   const groups=plan.groups.filter(g=>g.class_id===cid&&(!r.pair||g.label?.includes(' · '+r.pair+'='+(r.side+1)))).map(g=>g.id);
   if(!groups.length)throw Error('Missing split group for '+r.cls+' '+r.subject);
   plan.activities.push({id:'historic-class:'+i,kind:'class',groups,dates,subject:smap.get(r.subject).id,target_count:r.n,min_count:r.pair?r.n:Math.max(1,r.n-1),max_count:r.pair?r.n:r.n+1});
 }
 // Default website test policy: the confirmed daily cap is authoritative.
 // Weekly limits and residential eligibility are provisional test settings, never DB edits.
 const family=s=>s.replace(/ \((Local|Migration)\)$/,'');
 for(const t of plan.teachers){const rec=verified.find(x=>x.id===t.id),person=src.roster.find(x=>x.code===rec.code),d=compact(person.designation);const existing=new Set(t.subjects);
   const direct=new Set(src.rows.filter(r=>r.sourceCode===rec.code).map(r=>family(r.subject)));
   if(/HIN/.test(d))direct.add('Hindi');if(/MAR/.test(d))direct.add('Marathi');if(/COUNSEL/.test(d))direct.add('Counseling');if(/COMP|FCSA/.test(d)){direct.add('Computer');direct.add('Skill/IT');}
   for(const s of subjects)if(direct.has(family(s.name)))existing.add(s.id);
   t.subjects=[...existing];t.max_main_weekly=36;t.max_remedial_weekly=5;t.max_evening_weekly=4;
   // Gender eligibility from explicit roster honorific or designation for this test only.
   const honor=normalize(person.name).toUpperCase();const gender=/FEMALE/.test(d)||/^(MRS|MS)\b/.test(honor)?'female':/MALE/.test(d)||/^MR\b/.test(honor)?'male':undefined;
   t.gender=gender;t.roles=['remedial','mod',...(gender?['evening','holiday_duty']:[])];
 }
 refreshSmartRemedial(plan);
 const checked=validatePlan(plan,master);const issues=preflight(checked);
 return {master,newSubjects,checked,issues,lessons:[...lessons.values()]};
}
function readOwned(live){const teacherById=new Map(live.teachers.map(t=>[t.id,t]));for(const m of live.mappings){const synthetic=teacherById.get(m.teacher_id)?.code.startsWith('UI-T-');const historical=Array.isArray(m.allocations)&&m.allocations.length>0&&m.allocations.every(a=>a.source===marker);if(!synthetic&&!historical)throw Error('Existing non-test class allocations detected; refusing to replace them.');}}
const q=s=>s===null?'NULL':"'"+String(s).replace(/'/g,"''")+"'";
function sqlFor(out,live){const {master,newSubjects}=out;const rows=master.mappings.map(m=>`(${q(m.id)},${q(m.class_id)},${q(m.subject_id)},${q(m.teacher_id)},${m.periods_per_week},${q(JSON.stringify(m.allocations))}::jsonb)`);const classList=master.classes.map(c=>q(c.id)).join(',');const staffList=master.teachers.map(t=>q(t.id)).join(',');return `-- HISTORICAL WEBSITE ACCEPTANCE ONLY. Verify the test project in Supabase.\n-- Preserves staff, subjects, and saved drafts. Only replaces synthetic/test mappings.\nbegin;\nlock table public.class_subjects in share row exclusive mode;\ndo $$ begin\n  if (select count(*) from public.classes where id in (${classList}))<>14 or (select count(*) from public.teachers where id in (${staffList}))<>${master.teachers.length} then raise exception 'Wrong test database or changed directory'; end if;\n  if exists(select 1 from public.schedule_versions where status='published') then raise exception 'Published schedule exists; do not replace test data'; end if;\n  if exists(select 1 from public.class_subjects m where not (exists(select 1 from public.teachers t where t.id=m.teacher_id and t.code like 'UI-T-%') or (jsonb_array_length(m.allocations)>0 and not exists(select 1 from jsonb_array_elements(m.allocations) a where a->>'source' is distinct from '${marker}')))) then raise exception 'Non-test allocations exist'; end if;\nend $$;\n${newSubjects.length?'insert into public.subjects(id,name,subject_type,is_parallel,applicable_groups) values\n'+newSubjects.map(s=>`(${q(s.id)},${q(s.name)},${q(s.subject_type)},false,array['Junior','Middle','Senior'])`).join(',\n')+';\n':''}delete from public.class_subjects;\ninsert into public.class_subjects(id,class_id,subject_id,teacher_id,periods_per_week,allocations) values\n${rows.join(',\n')};\ncommit;\n-- ${rows.length} historical class-subject test rows. No actual school changes.\n`;}
const args=process.argv.slice(2);let source;
if(args[0]==='--self-test-json'){
 source=extract(JSON.parse(readFileSync(args[1],'utf8')));
 const live={teachers:source.roster.map(r=>({id:randomUUID(),code:r.code,full_name:r.name,designation:r.designation,subject:'',is_active:true,max_main_periods:0,max_remedial:0,max_evening:0})),classes:sections.map((name,i)=>({id:randomUUID(),name,group_type:i<6?'Junior':i<10?'Middle':'Senior',display_order:i+1})),subjects:[],mappings:[]};
 const out=prepare(source,live);console.log('Historical fixture:',{occupied:source.occupied,parallel:source.paired,blank:source.blank,subjectEntries:source.rows.length,roster:source.roster.length,mappings:out.master.mappings.length,groups:out.checked.groups.length,activities:out.checked.activities.length,issues:out.issues});
 if(out.issues.length)process.exitCode=1;else console.log('PASS: preflight and validation; feasibility still requires CP-SAT');
 if(args[2])writeFileSync(args[2],JSON.stringify(out.checked));
} else {
 const [tt,staff]=args.length===2?args:[resolve(root,'reference','TIME TABLE2025-26-2-(01-04-2025-26).xlsx'),resolve(root,'reference','TIME TABLE 2025-26(01-04-02025-26).xlsx')];
 const {default:ExcelJS}=await import('exceljs');async function sheet(path,name){const b=new ExcelJS.Workbook();await b.xlsx.readFile(path);const s=b.getWorksheet(name);if(!s)throw Error('Missing sheet '+name+' in '+path);const rows=[];for(let i=1;i<=s.rowCount;i++){const row=s.getRow(i);rows.push(Array.from({length:s.columnCount},(_,j)=>{const val=row.getCell(j+1).value;return val&&typeof val==='object'?(val.text??val.result??val.richText?.map(x=>x.text).join('')??''):val;}));}return rows;}
 source=extract({timetable:await sheet(tt,'CLASS TT'),roster:await sheet(staff,'SHOT CUT NAMES OF STAFF')});
 console.log(`Read ${source.roster.length} reviewed roster codes and ${source.occupied} occupied cells (${source.paired} parallel, ${source.blank} blank).`);
 const env=Object.fromEntries(readFileSync(resolve(root,'.env.local'),'utf8').split(/\r?\n/).filter(l=>/^[A-Za-z_][A-Za-z0-9_]*=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).trim()];}));
 if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY||env.SUPABASE_URL!==env.VITE_SUPABASE_URL)throw Error('Check test .env.local.');
 const u=new URL(env.SUPABASE_URL);if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co'))throw Error('Expected hosted Supabase test project.');const ref=u.hostname.split('.')[0];
 const rl=createInterface({input:process.stdin,output:process.stdout});let answer;try{answer=await rl.question(`Verify your disposable test project. Type PREPARE ${ref}: `);}finally{rl.close();}if(answer!==`PREPARE ${ref}`){console.log('Cancelled. No changes.');process.exit(0);}
 const {createClient}=await import('@supabase/supabase-js');const db=createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const read=async (table,cols='*')=>{const {data,error}=await db.from(table).select(cols);if(error)throw Error(`${table}: ${error.message}`);return data;};
 const [classes,subjects,teachers,mappings,versions]=await Promise.all([read('classes'),read('subjects'),read('teachers'),read('class_subjects'),read('schedule_versions','id,status')]);
 if(versions.some(v=>v.status==='published'))throw Error('Published schedule found. Use a test project with no published schedule.');
 const live={classes,subjects,teachers,mappings};readOwned(live);const out=prepare(source,live);
 const review={source:{occupied:source.occupied,parallel:source.paired,blank:source.blank,entries:source.rows.length,roster:source.roster.length},unresolved:source.unknown,assumptions:['Historical names and subjects; unresolved codes use qualified reviewed staff pool, not guessed identities.','HC with nurse code = Health Check; HC with SUPW code = Handicraft.','Parallel elective pairs use provisional disjoint student groups; review actual composition.','Full-class subject targets drawn from the workbook; ranges +/- one, pair counts exact.','Test roles and weekly limits 36 academic / 5 remedial / 4 evening; verify eligibility and gender before generating.','No live school publication.'],preflight:out.issues,allocations:out.master.mappings.map(m=>({class:classes.find(c=>c.id===m.class_id).name,subject:out.master.subjects.find(s=>s.id===m.subject_id).name,periods:m.periods_per_week,source_allocations:m.allocations.map(({source_code,parallel_group,periods_per_week,teacher_code})=>({source_code,parallel_group,periods_per_week,teacher_code}))}))};
 writeFileSync(resolve(root,'historical-test-review.json'),JSON.stringify(review,null,2));
 if(out.issues.length){console.error('Preflight issues: '+JSON.stringify(out.issues.slice(0,20),null,2));console.error('No SQL generated. Do not use any earlier historical-test-seed.sql or historical-test-plan.json. Review historical-test-review.json. No database changes.');process.exitCode=1;}
 else {writeFileSync(resolve(root,'historical-test-seed.sql'),sqlFor(out,live));writeFileSync(resolve(root,'historical-test-plan.json'),JSON.stringify(out.checked,null,2));console.log(`PASS: ${out.master.mappings.length} class-subject records; ${out.checked.groups.length} groups; ${out.checked.activities.length} activities.`);console.log('Review historical-test-review.json, then execute historical-test-seed.sql only in test Supabase and import historical-test-plan.json in Review. No database changes yet.');}
}
