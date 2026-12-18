import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import {randomUUID} from 'node:crypto';
export const localDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
const MAX_FILE=128*1024*1024;
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const name=(s)=>typeof s==='string'&&/^[a-zA-Z0-9._:/-]{1,100}$/.test(s)?s:'unknown';
function dateOf(raw){try{const d=new Date(raw);return Number.isFinite(d.getTime())?localDay(d):null}catch{return null}}
function pair(i,o){i=count(i);o=count(o);return i===null||o===null||!Number.isSafeInteger(i+o)?null:{input:i,output:o};}
export async function* walk(dir,extension){
 let entries;try{const stat=await fs.promises.lstat(dir);if(stat.isSymbolicLink())return;if(stat.isFile()){if(extension(dir)&&stat.size<=MAX_FILE)yield dir;return;}entries=await fs.promises.readdir(dir,{withFileTypes:true});}catch{return;}
 for(const e of entries){const f=path.join(dir,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())yield* walk(f,extension);else if(e.isFile()&&extension(f)){try{if((await fs.promises.stat(f)).size<=MAX_FILE)yield f;}catch{/* file removed */}}}
}
async function* jsonl(file){
 const stream=fs.createReadStream(file,{encoding:'utf8'});const lines=readline.createInterface({input:stream,crlfDelay:Infinity});
 try{for await(const line of lines){try{yield JSON.parse(line)}catch{/* malformed or partially written line */}}}catch{/* unreadable */}finally{lines.close();stream.destroy();}
}
export async function collect({date=localDay(),deviceId,roots=defaultRoots()}){
 const records=new Map(),totals=new Map(),warnings=[];
 function put(id,tool,model,stamp,p){const d=dateOf(stamp);if(d!==date||!p||!id)return;const k=tool+'|'+id;const old=records.get(k);if(!old||p.input+p.output>old.input+old.output)records.set(k,{tool,model:name(model),...p});}
 const codexSeen=new Set();
 for(const root of roots.codex??[])for await(const file of walk(root,f=>f.endsWith('.jsonl'))){
  let model='unknown',session=file,prev={input:0,output:0},ordinal=0;
  for await(const x of jsonl(file)){
   if(x.type==='session_meta')session=x.payload?.id??session;
   if(x.type==='turn_context')model=name(x.payload?.model??model);
   if(x.type!=='event_msg'||x.payload?.type!=='token_count')continue;
   const u=x.payload.info?.total_token_usage;
   if(!u)continue;
   const cur=pair(u.input_tokens,u.output_tokens);if(!cur)continue;
   const p=pair(cur.input-prev.input,cur.output-prev.output);
   // Repeated or lower snapshots cannot create extra usage.
   if(!p||p.input+p.output===0)continue;
   prev=cur;ordinal++;
   const dedup=session+'|'+cur.input+'|'+cur.output;
   if(codexSeen.has(dedup))continue;codexSeen.add(dedup);
   put(dedup,'codex',model,x.timestamp,p);
  }
 }
 for(const root of roots['claude-code']??[])for await(const file of walk(root,f=>f.endsWith('.jsonl'))){
  for await(const x of jsonl(file)){
   if(x.type!=='assistant')continue;
   const m=x.message,u=m?.usage;if(!u||!m?.id)continue;
   const i=count(u.input_tokens),read=count(u.cache_read_input_tokens??0),write=count(u.cache_creation_input_tokens??0);
   if(i===null||read===null||write===null)continue;
   put(m.id,'claude-code',m.model,x.timestamp,pair(i+read+write,u.output_tokens));
  }
 }
 function gemini(m,session){
  if(m.type!=='gemini'||!m.tokens||!m.id)return;
  const t=m.tokens, input=count(t.input),total=count(t.total);
  // Gemini total includes additional non-prompt tokens, e.g. thoughts.
  const output=total!==null&&input!==null?total-input:count(t.output);
  put(session+'|'+m.id,'gemini-cli',m.model,m.timestamp,pair(input,output));
 }
 for(const root of roots['gemini-cli']??[])for await(const file of walk(root,f=>/[/\\]chats[/\\].*\.(json|jsonl)$/.test(f)||/session-.*\.(json|jsonl)$/.test(path.basename(f)))){
  if(file.endsWith('.jsonl')){
   let session=path.basename(file).replace(/\.jsonl$/,'');
   for await(const x of jsonl(file)){if(x.sessionId)session=x.sessionId;gemini(x,session);}
  }else{try{const x=JSON.parse(await fs.promises.readFile(file,'utf8'));for(const m of x.messages??[])gemini(m,x.sessionId??path.basename(file).replace(/\.json$/,''));}catch{/* malformed */}}
 }
 for(const r of records.values()){
  const k=r.tool+'|'+r.model,old=totals.get(k)??{date,tool:r.tool,model:r.model,input_tokens:0,output_tokens:0,total_tokens:0,device_id:deviceId};
  old.input_tokens+=r.input;old.output_tokens+=r.output;old.total_tokens=old.input_tokens+old.output_tokens;totals.set(k,old);
 }
 return {rows:[...totals.values()].sort((a,b)=>(a.tool+a.model).localeCompare(b.tool+b.model)),warnings};
}
export function defaultRoots(){const h=os.homedir(),codex=process.env.CODEX_HOME||path.join(h,'.codex');return {codex:[path.join(codex,'sessions'),path.join(codex,'archived_sessions')],'claude-code':[path.join(process.env.CLAUDE_CONFIG_DIR||path.join(h,'.claude'),'projects')],'gemini-cli':[path.join(process.env.GEMINI_CLI_HOME||h,'.gemini','tmp')]};}
export async function deviceId(){const d=path.join(os.homedir(),'.token-territory-sync'),f=path.join(d,'device-id');await fs.promises.mkdir(d,{recursive:true,mode:0o700});try{const id=(await fs.promises.readFile(f,'utf8')).trim();if(/^[a-zA-Z0-9_-]{8,128}$/.test(id))return id;}catch{/* new device */}
 const id=randomUUID();try{await fs.promises.writeFile(f,id,{mode:0o600,flag:'wx'});return id;}catch{const old=(await fs.promises.readFile(f,'utf8')).trim();if(!/^[a-zA-Z0-9_-]{8,128}$/.test(old))throw Error('裝置識別碼檔案無效，請手動檢查。');return old;}
}
