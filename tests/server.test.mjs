import {it,expect} from 'vitest';
import {createServer} from 'node:http';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {day} from '../shared/rules.mjs';
it('account registration, sync token, repeat upload, ownership, and failure charging over HTTP',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'territory-server-'));
 process.env.TERRITORY_DATA_FILE=path.join(root,'game.json');
 const {api}=await import('../server/api.mjs');
 const s=createServer((req,res)=>api(req,res,()=>{res.statusCode=404;res.end()}));
 await new Promise(r=>s.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+s.address().port;
 async function post(route,body,headers={}){const r=await fetch(base+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});return {r,data:await r.json()}}
 try{
  const unauth=await post('sync-token',{});expect(unauth.r.status).toBe(401);
  const a=await post('register',{name:'甲方 Agent',password:'test-password'});
  const b=await post('register',{name:'乙方 Agent',password:'test-password'});
  expect(a.r.status).toBe(200);expect(b.r.status).toBe(200);
  const ca={Cookie:a.r.headers.get('set-cookie').split(';')[0]},cb={Cookie:b.r.headers.get('set-cookie').split(';')[0]};
  const ta=await post('sync-token',{},ca),tb=await post('sync-token',{},cb);
  const rows=[{date:day(),tool:'codex',model:'gpt-test',device_id:'device-12345678',input_tokens:1600,output_tokens:400,total_tokens:2000}];
  let u=await post('sync',rows,{Authorization:'Bearer '+ta.data.token});expect(u.data.pool).toBe(2000);
  u=await post('sync',rows,{Authorization:'Bearer '+ta.data.token});expect(u.data.event.delta).toBe(0);
  u=await post('sync',rows,{Authorization:'Bearer '+tb.data.token});expect(u.data.pool).toBe(2000);
  const aTeam=a.data.game.players.find(p=>p.id===a.data.me).team,bTeam=b.data.game.players.find(p=>p.id===b.data.me).team;
  expect(['blue','green','white','red']).toContain(aTeam);expect(['blue','green','white','red']).toContain(bTeam);
  expect((await post('deploy',{regionId:'chiayi-city',amount:500},ca)).data.event.outcome).toBe('capture');
  expect((await post('deploy',{regionId:'chiayi-city',amount:500},cb)).data.event.outcome).toBe(aTeam===bTeam?'reinforce':'fail');
  expect((await post('deploy',{regionId:'chiayi-city',amount:1},cb)).data.event.outcome).toBe(aTeam===bTeam?'reinforce':'steal');
  const state=JSON.parse(await fs.readFile(process.env.TERRITORY_DATA_FILE,'utf8'));expect(state.game.regions.find(x=>x.id==='chiayi-city').owner).toBe(bTeam);
  expect(state.game.regions.find(x=>x.id==='chiayi-city').forces[bTeam]).toBe(aTeam===bTeam?1001:501);
  const repeat=await post('login',{name:'甲方 Agent',password:'test-password'});expect(repeat.data.game.players.find(p=>p.id===a.data.me).team).toBe(aTeam);
  expect(JSON.stringify(state)).not.toContain('test-password');expect(JSON.stringify(state)).not.toContain(ta.data.token);
 }finally{await new Promise(r=>s.close(r));await fs.rm(root,{recursive:true,force:true});delete process.env.TERRITORY_DATA_FILE;}
});
