// Isolated browser fixture: real import UI/parser, local test transport. Never uses Supabase credentials.
import { build } from 'esbuild';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import ExcelJS from 'exceljs';
const dir=path.resolve('node_modules/.cache/import-browser');
await mkdir(dir,{recursive:true});
const w=new ExcelJS.Workbook();
const roster=w.addWorksheet('Staff');
roster.addRow(['No','NAME','DESIGNATION','SHORT NAME']);
roster.addRow([1,'Teacher Alpha','TGT-MATHS','TA']);
roster.addRow([2,'Teacher Beta','TGT-HIN','TB']);
const tt=w.addWorksheet('CLASS TT');
tt.addRow(['CLASS-VIA']);
tt.addRow(['MON','MATHS/HIN (TA/TB)']);
tt.addRow(['TUE','ENG (UNKNOWN)']);
await w.xlsx.writeFile(path.join(dir,'fixture.xlsx'));
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';import {ImportPage} from './src/routes/import';import {Toaster} from 'sonner';createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><p>Isolated import test — no live school data</p><ImportPage/><Toaster/><button onClick={async()=>{document.getElementById('saved').textContent=JSON.stringify(await (await fetch('/saved')).json())}}>Read saved test records</button><pre id="saved"/></QueryClientProvider>);`,resolveDir:process.cwd(),loader:'tsx'},outfile:path.join(dir,'app.js'),bundle:true,platform:'browser',jsx:'automatic',plugins:[{name:'test-transport',setup(b){b.onResolve({filter:/integrations\/supabase\/client$/},()=>({path:'test-client',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const supabase={rpc:async(name,args)=>{try{const r=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args.draft)});const data=await r.json();return r.ok?{data,error:null}:{data:null,error:{message:data.message}}}catch(e){return {data:null,error:{message:e.message}}}}};`,loader:'js'}));}}]});
let saved=null;
http.createServer(async(req,res)=>{
  if(req.url==='/save') {let body='';for await(const c of req)body+=c;const d=JSON.parse(body);if(d.teachers.some(t=>t.code==='FAIL')){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'Simulated database failure; no changes saved'}));return;}saved=d;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({teachers:d.teachers.length,classes:d.classes.length,subjects:d.subjects.length,mappings:d.mappings.length,warnings:[]}));return;}
  if(req.url==='/saved'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(saved));return;}
  if(req.url==='/app.js'){res.setHeader('Content-Type','application/javascript');res.end(await readFile(path.join(dir,'app.js')));return;}
  res.setHeader('Content-Type','text/html');res.end('<html><head><title>Import browser verification</title><style>body{font:14px Arial;margin:24px}table{border-collapse:collapse;display:block;overflow:auto;max-height:250px}td,th{padding:5px;border:1px solid #ddd}input{padding:6px}button{padding:8px;margin:5px}h2{margin-top:25px}fieldset{border:0}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
}).listen(8087,'127.0.0.1',()=>console.log('Import test harness http://127.0.0.1:8087; fixture '+path.join(dir,'fixture.xlsx')));
