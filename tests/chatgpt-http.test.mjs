import {it,expect,vi} from 'vitest';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Test-only provider transport. Production has no endpoint or env switch that accepts fake usage.
vi.mock('../server/chatgpt.mjs',async(importOriginal)=>{
 const actual=await importOriginal();
 return {...actual,createChatGPTService:()=>actual.createChatGPTService({
  verify:async()=>({sub:'test-verified-subject',email:'tester@example.test'}),
  fetcher:async(url,options)=>{
   if(url.endsWith('/token')){
    expect(options.body.get('client_id')).toBe('oaiapp_http_test');
    return Response.json({access_token:'secret-test-access',refresh_token:'secret-test-refresh',id_token:'secret-test-id',token_type:'Bearer',expires_in:3600,scope:'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'});
   }
   if(url.endsWith('/models'))return Response.json({models:[{slug:'test-model',display_name:'Test Model',visibility:'list'}]});
   if(url.endsWith('/responses'))return new Response('data: '+JSON.stringify({type:'response.completed',response:{id:'resp_http_test',status:'completed',usage:{input_tokens:650,output_tokens:20,total_tokens:670},output:[{type:'message',content:[{type:'output_text',text:'synthetic private answer'}]}]}})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
   if(url.endsWith('/revoke'))return new Response('');
   throw Error('Unexpected URL');
  }
 })};
});

it('OAuth start, protected callback and account creation, models, confirmed inference, deployment, disconnect, returning identity',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'territory-siwc-'));
 process.env.TERRITORY_DATA_FILE=path.join(dir,'game.json');
 const {api}=await import('../server/api.mjs');
 const server=createServer((req,res)=>api(req,res,()=>{res.statusCode=404;res.end()}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 async function post(route,body,cookie){const r=await fetch(base+'/api/'+route,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return {r,data:await r.json()}}
 async function get(route,cookie){const r=await fetch(base+'/api/'+route,{headers:cookie?{Cookie:cookie}:{}});return {r,data:await r.json()}}
 const complete=async(start)=>{
  const oauthCookie=start.r.headers.getSetCookie()[0].split(';')[0];
  const url=new URL(start.data.url),q=new URLSearchParams({state:url.searchParams.get('state'),code:'fake-code',client_id:'oaiapp_http_test'});
  const callback=await fetch(base+'/auth/callback?'+q,{headers:{Cookie:oauthCookie},redirect:'manual'});
  expect(callback.headers.get('location')).toBe('/?chatgpt=connected');
  return callback.headers.getSetCookie().find(x=>x.startsWith('territory_session=')).split(';')[0];
 };
 try{
  const start=await post('chatgpt/start',{});
  expect(start.r.status).toBe(200);
  const bad=await fetch(base+'/auth/callback?state='+new URL(start.data.url).searchParams.get('state')+'&code=fake&client_id=oaiapp_http_test',{redirect:'manual'});
  expect(bad.headers.get('location')).toBe('/?chatgpt=failed');
  const cookie=await complete(start);
  const initial=(await get('state',cookie)).data;
  const player=initial.game.players[0];expect(['blue','green','white','red']).toContain(player.team);
  expect((await get('chatgpt/status',cookie)).data.connected).toBe(true);
  expect((await get('chatgpt/status',cookie)).data.welcome).toBe(true);
  await post('chatgpt/ack',{},cookie);
  expect((await get('chatgpt/status',cookie)).data.welcome).toBe(false);
  expect((await get('chatgpt/models',cookie)).data.models[0].slug).toBe('test-model');
  const result=await post('chatgpt/infer',{model:'test-model',prompt:'Test private question'},cookie);
  expect(result.data.credited).toBe(670);expect(result.data.text).toBe('synthetic private answer');
  expect(result.data.game.players[0].pool).toBe(670);
  expect((await post('deploy',{regionId:'chiayi-city',amount:500},cookie)).data.event.outcome).toBe('capture');
  const persisted=await fs.readFile(process.env.TERRITORY_DATA_FILE,'utf8');
  for(const secret of ['secret-test-access','secret-test-refresh','secret-test-id','test-verified-subject','Test private question','synthetic private answer','tester@example.test','resp_http_test'])expect(persisted).not.toContain(secret);
  expect((await post('chatgpt/disconnect',{},cookie)).data.revoked).toBe(true);
  expect((await get('chatgpt/status',cookie)).data.connected).toBe(false);
  const status=await get('chatgpt/status',cookie),returning=await post('chatgpt/start',{profileId:status.data.profiles[0].id},cookie);
  expect(new URL(returning.data.url).searchParams.get('client_id')).toBe('oaiapp_http_test');
  const cookie2=await complete(returning);
  const resumed=(await get('state',cookie2)).data;
  expect(resumed.me).toBe(initial.me);expect(resumed.game.players[0].team).toBe(player.team);expect(resumed.game.players[0].pool).toBe(170);
 }finally{await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});delete process.env.TERRITORY_DATA_FILE;}
});
