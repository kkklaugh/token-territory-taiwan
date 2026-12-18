import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto';
import {createGame,publicGame,syncUsage,deploy,day,DAILY_CAP,makePlayer,migrateGame} from '../shared/rules.mjs';
import {createChatGPTService,creditChatGPT,checkPrompt,CALL_LIMIT} from './chatgpt.mjs';
const root=path.resolve(import.meta.dirname,'..');
const file=process.env.TERRITORY_DATA_FILE||path.join(root,'.data','game.json');
const regions=JSON.parse(fs.readFileSync(path.join(root,'src/data/counties.json'),'utf8'));
let db;
function load(){if(!db){if(fs.existsSync(file)){db=JSON.parse(fs.readFileSync(file,'utf8'));if(db.game.version!==3)save({...db,game:migrateGame(db.game)});}else db={game:createGame(regions),accounts:{}};}return db;}
function save(next){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600});fs.renameSync(tmp,file);db=next;}
const hash=x=>createHash('sha256').update(x).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
const chatgpt=createChatGPTService();
const sessions=new Map(),syncTokens=new Map(),loginAttempts=new Map();
function clean(map){for(const [k,v] of map)if(v.expires<Date.now())map.delete(k);}
function auth(req,kind){const raw=kind==='sync'?String(req.headers.authorization??'').match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1]:String(req.headers.cookie??'').match(/(?:^|; )territory_session=([A-Za-z0-9_-]+)/)?.[1];const store=kind==='sync'?syncTokens:sessions;clean(store);return raw?store.get(hash(raw))?.id:null;}
function respond(res,status,obj){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(obj));}
function error(message,status=400){const e=new Error(message);e.status=status;throw e;}
async function json(req){let raw='';for await(const c of req){raw+=c.toString();if(raw.length>250000)error('資料過大',413);}try{return JSON.parse(raw||'{}')}catch{error('JSON 格式錯誤');}}
function signIn(res,id){const token=random();clean(sessions);sessions.set(hash(token),{id,expires:Date.now()+8*3600000});res.setHeader('Set-Cookie',[...(res.getHeader('Set-Cookie')??[]),'territory_session='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800']);}
function isLoopback(req){
 const port=req.socket.localPort;
 return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&
  req.headers.host==='127.0.0.1:'+port;
}
function cookie(req,name){return String(req.headers.cookie??'').split(/;\s*/).find(x=>x.startsWith(name+'='))?.slice(name.length+1)}
function callbackRedirect(res,status){
 res.statusCode=303;res.setHeader('Location','/?chatgpt='+status);res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','no-referrer');res.end();
}
async function callback(req,res){
 if(!isLoopback(req)||req.method!=='GET')return respond(res,403,{error:'ChatGPT 授權只允許本機 loopback。'});
 res.setHeader('Set-Cookie',['territory_oauth_state=; HttpOnly; SameSite=Lax; Path=/auth/callback; Max-Age=0']);
 const params=new URL(req.url,'http://127.0.0.1:'+req.socket.localPort).searchParams;
 if(!params.get('state')||cookie(req,'territory_oauth_state')!==params.get('state'))return callbackRedirect(res,'failed');
 let result;
 try{
  result=await chatgpt.finish(params);
  if(result.denied)return callbackRedirect(res,'denied');
  const state=load(),links=state.chatgptLinks??{},existing=Object.values(links).find(x=>x.clientId===result.clientId);
  if(existing&&existing.subject!==result.subject)error('帳號不符。',401);
  if(existing&&result.playerId&&existing.playerId!==result.playerId)error('此帳號已連結至其他陣營。',409);
  const id=existing?.playerId??result.playerId??randomUUID();
  const prev=Object.values(links).find(x=>x.playerId===id);
  if(prev&&prev.clientId!==result.clientId)error('請使用已登記的 ChatGPT 帳號。',409);
  if(chatgpt.busy(id))error('AI 請求進行中。',409);
  const key=existing?.id??randomUUID();
  const player=state.game.players.find(p=>p.id===id)??makePlayer({id,name:'ChatGPT Agent '+(state.game.players.length+1),pool:0,synced:0});
  save({...state,chatgptLinks:{...links,[key]:{id:key,playerId:id,clientId:result.clientId,subject:result.subject,label:result.label,welcomeSeen:existing?.welcomeSeen??false}},
   game:state.game.players.some(p=>p.id===id)?state.game:{...state.game,players:[...state.game.players,player]}});
  await chatgpt.attach(id,result);signIn(res,id);
  return callbackRedirect(res,'connected');
 }catch(e){if(result?.token)await chatgpt.discard(result);return callbackRedirect(res,e.status===403?'permission':'failed')}
}
export async function api(req,res,next){
 const route=req.url?.split('?')[0];
 if(route==='/auth/callback')return callback(req,res);
 if(!route?.startsWith('/api/'))return next();
 const method=req.method;
 // This server is for localhost prototype use; reject cross-origin browser writes.
 const origin=req.headers.origin, host=req.headers.host;
 if(origin&&origin!=='http://'+host&&origin!=='https://'+host)return respond(res,403,{error:'拒絕跨來源請求。'});
 try{
  if(method==='POST'&&!String(req.headers['content-type']).startsWith('application/json'))error('要求 JSON',415);
  if(route.startsWith('/api/chatgpt/')){
   if(!isLoopback(req))error('ChatGPT 授權需從 http://127.0.0.1:本機連接埠 開啟。',403);
   const playerId=auth(req,'session'),state=load(),links=state.chatgptLinks??{};
   const own=Object.values(links).find(x=>x.playerId===playerId);
   if(route==='/api/chatgpt/status'&&method==='GET'){
    const profiles=Object.values(links).filter(p=>!playerId||p.playerId===playerId).map(p=>({id:p.id,label:p.label+' · '+p.id.slice(0,4)}));
    return respond(res,200,{connected:!!playerId&&chatgpt.connected(playerId),label:own?.label??null,signedIn:!!playerId,welcome:!!own&&!own.welcomeSeen,profiles});
   }
   if(route==='/api/chatgpt/start'&&method==='POST'){
    const {profileId}=await json(req),profile=profileId?links[profileId]:own;
    if(profileId&&(!Object.hasOwn(links,profileId)||!profile||(playerId&&playerId!==profile.playerId)))error('找不到此帳號的授權紀錄。',404);
    if(!state.chatgptHostId)save({...state,chatgptHostId:'urn:uuid:'+randomUUID()});
    const url=chatgpt.start({hostId:load().chatgptHostId,port:req.socket.localPort,profile,playerId});
    res.setHeader('Set-Cookie','territory_oauth_state='+new URL(url).searchParams.get('state')+'; HttpOnly; SameSite=Lax; Path=/auth/callback; Max-Age=600');
    return respond(res,200,{url});
   }
   if(!playerId)error('尚未登入。',401);
   if(route==='/api/chatgpt/ack'&&method==='POST'){
    if(!own||!chatgpt.connected(playerId))error('請先授權 ChatGPT。',401);
    save({...state,chatgptLinks:{...links,[own.id]:{...own,welcomeSeen:true}}});return respond(res,200,{ok:true});
   }
   if(route==='/api/chatgpt/models'&&method==='GET')return respond(res,200,{models:await chatgpt.models(playerId)});
   if(route==='/api/chatgpt/disconnect'&&method==='POST')return respond(res,200,{revoked:await chatgpt.disconnect(playerId)});
   if(route==='/api/chatgpt/infer'&&method==='POST'){
    const {model,prompt:value}=await json(req),{prompt,hash:promptHash}=checkPrompt(value);
    if(!chatgpt.connected(playerId))error('請先授權 ChatGPT。',401);
    if(chatgpt.busy(playerId))error('已有 AI 請求處理中。',409);
    const current=load(),today=day(),dkey=JSON.stringify([playerId,today]),prev=current.chatgptCalls?.[dkey]??{count:0,hashes:[],last:0};
    if((current.game.daily[dkey]??0)>=DAILY_CAP)error('今日火力認列上限已達，請勿額外消耗 ChatGPT 用量。',429);
    if(prev.count>=CALL_LIMIT)error('今日 AI 問答次數已達原型上限。',429);
    if(prev.last>Date.now()-10000)error('請至少間隔 10 秒再送出正常問題。',429);
    if(prev.hashes.includes(promptHash))error('今日已使用相同問題，請改用其他正常問題。',409);
    save({...current,chatgptCalls:{...current.chatgptCalls,[dkey]:{...prev,count:prev.count+1,last:Date.now()}}});
    const usage=await chatgpt.infer(playerId,model,prompt);
    const latest=load(),result=creditChatGPT(latest,playerId,usage,model,{today});
    const entry=result.state.chatgptCalls[dkey];
    save({...result.state,chatgptCalls:{...result.state.chatgptCalls,[dkey]:{...entry,hashes:[...entry.hashes,promptHash]}}});
    const {input_tokens,output_tokens,total_tokens,text}=usage;
    return respond(res,200,{game:publicGame(result.state.game),event:result.event,credited:result.credited,duplicate:result.duplicate,
     usage:{input_tokens,output_tokens,total_tokens},text});
   }
   return respond(res,404,{error:'未找到 ChatGPT 端點'});
  }
  if(route==='/api/register'||route==='/api/login'){
   if(method!=='POST')error('Method not allowed',405);
   const {name,password}=await json(req);
   if(typeof name!=='string'||!/^[-_\p{L}\p{N} ]{2,24}$/u.test(name.trim())||typeof password!=='string'||password.length<8||password.length>128)error('名稱需 2–24 字；密碼至少 8 字。');
   const key=name.trim().normalize('NFKC').toLowerCase(),state=load(),account=Object.hasOwn(state.accounts,key)?state.accounts[key]:undefined;
   const attemptKey=String(req.socket.remoteAddress)+'|'+key;clean(loginAttempts);const attempt=loginAttempts.get(attemptKey);
   if(attempt?.count>=10)error('登入嘗試過多，請 5 分鐘後再試。',429);
   loginAttempts.set(attemptKey,{count:(attempt?.count??0)+1,expires:Date.now()+300000});
   if(route==='/api/register'){
    if(account)error('名稱已存在。',409);
    const id=randomUUID(),salt=randomBytes(16).toString('hex'),digest=scryptSync(password,salt,64).toString('hex');
    const player=makePlayer({id,name:name.trim(),pool:0,synced:0});
    save({...state,accounts:{...state.accounts,[key]:{id,salt,digest}},game:{...state.game,players:[...state.game.players,player]}});
    loginAttempts.delete(attemptKey);signIn(res,id);return respond(res,200,{me:id,game:publicGame(load().game)});
   }
   if(!account||!timingSafeEqual(scryptSync(password,account.salt,64),Buffer.from(account.digest,'hex')))error('名稱或密碼錯誤。',401);
   loginAttempts.delete(attemptKey);signIn(res,account.id);return respond(res,200,{me:account.id,game:publicGame(state.game)});
  }
  if(route==='/api/sync'&&method==='POST'){
   const id=auth(req,'sync');if(!id)error('同步 Token 無效或已過期。',401);
   const rows=await json(req),state=load(),result=syncUsage(state.game,id,rows);
   save({...state,game:result.game});return respond(res,200,{event:result.event,pool:result.game.players.find(p=>p.id===id).pool});
  }
  const id=auth(req,'session');if(!id)error('尚未登入。',401);
  if(route==='/api/state'&&method==='GET')return respond(res,200,{me:id,game:publicGame(load().game)});
  if(route==='/api/logout'&&method==='POST'){
   const revoked=await chatgpt.disconnect(id);
   const raw=String(req.headers.cookie??'').match(/(?:^|; )territory_session=([A-Za-z0-9_-]+)/)?.[1];if(raw)sessions.delete(hash(raw));
   for(const [k,v] of syncTokens)if(v.id===id)syncTokens.delete(k);
   res.setHeader('Set-Cookie','territory_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return respond(res,200,{ok:true,revoked});
  }
  if(route==='/api/sync-token'&&method==='POST'){
   clean(syncTokens);const token=random(),expires=Date.now()+15*60000;
   for(const [k,v] of syncTokens)if(v.id===id)syncTokens.delete(k);
   syncTokens.set(hash(token),{id,expires});return respond(res,200,{token,expires});
  }
  if(route==='/api/deploy'&&method==='POST'){
   const {regionId,amount}=await json(req),state=load(),result=deploy(state.game,id,regionId,amount);
   save({...state,game:result.game});return respond(res,200,{game:publicGame(result.game),event:result.event});
  }
  return respond(res,404,{error:'未找到端點'});
 }catch(e){return respond(res,e.status??400,{error:e instanceof Error&&e.status?e.message:e instanceof Error&&['資料','Token','火力','超過','日期','工具','裝置','請','找','正式','需','防禦'].some(s=>e.message.startsWith(s))?e.message:'操作未完成，請重試。'});}
}
