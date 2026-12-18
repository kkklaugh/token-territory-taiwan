import {it,expect} from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {collect} from '../cli/collect.mjs';
it('reads usage fixtures, deduplicates and emits only daily stats',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'territory-fixture-'));
 try{
  const date='2026-12-19',time=date+'T01:00:00+08:00';
  for(const d of ['codex','claude','gemini/chats'])await fs.mkdir(path.join(root,d),{recursive:true});
  const total=(i,o)=>({timestamp:time,type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{input_tokens:i,output_tokens:o,total_tokens:i+o}}}});
  const log=[{type:'session_meta',payload:{id:'sess'}},{type:'turn_context',payload:{model:'gpt-test'}},total(100,20),total(100,20),total(160,40),{content:'PRIVATE SOURCE CODE'}];
  await fs.writeFile(path.join(root,'codex/a.jsonl'),log.map(JSON.stringify).join('\n'));
  await fs.writeFile(path.join(root,'codex/copy.jsonl'),log.map(JSON.stringify).join('\n'));
  const cl=(o)=>({type:'assistant',timestamp:time,message:{id:'msg-a',model:'claude-test',content:'PRIVATE',usage:{input_tokens:20,cache_read_input_tokens:30,cache_creation_input_tokens:10,output_tokens:o}}});
  await fs.writeFile(path.join(root,'claude/a.jsonl'),[cl(20),cl(30),cl(30)].map(JSON.stringify).join('\n'));
  const gem={type:'gemini',id:'msg-1',timestamp:time,model:'gemini-test',tokens:{input:80,output:10,thoughts:10,total:100},content:'PRIVATE'};
  await fs.writeFile(path.join(root,'gemini/chats/session-demo.json'),JSON.stringify({sessionId:'s',messages:[gem]}));
  await fs.writeFile(path.join(root,'gemini/chats/session-demo.jsonl'),[{sessionId:'s'},gem].map(JSON.stringify).join('\n'));
  const {rows}=await collect({date,deviceId:'device-test',roots:{codex:[path.join(root,'codex')],'claude-code':[path.join(root,'claude')],'gemini-cli':[path.join(root,'gemini')]}});
  expect(rows.map(r=>[r.tool,r.total_tokens])).toEqual([['claude-code',90],['codex',200],['gemini-cli',100]]);
  expect(JSON.stringify(rows)).not.toContain('PRIVATE');expect(rows.every(r=>Object.keys(r).length===7)).toBe(true);
 }finally{await fs.rm(root,{recursive:true,force:true})}
});
