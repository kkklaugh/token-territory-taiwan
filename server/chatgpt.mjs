// Official Sign in with ChatGPT (local OSS client). No API keys or private ChatGPT endpoints.
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {DAILY_CAP,TOKEN_MULTIPLIER,day} from '../shared/rules.mjs';

const ISSUER='https://auth.openai.com';
const RESOURCE='https://api.openai.com/v1';
const SCOPES='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const INITIAL_CLIENT='dynamic_agent_client';
const random=()=>randomBytes(32).toString('base64url');
const digest=(str,encoding='hex')=>createHash('sha256').update(str).digest(encoding);
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const int=x=>Number.isSafeInteger(x)&&x>=0;
const scopesOk=s=>typeof s==='string'&&['resource.invoke','chatgpt.tokens.use.direct'].every(x=>s.split(/\s+/).includes(x));
const jwks=createRemoteJWKSet(new URL(ISSUER+'/.well-known/jwks.json'));
export const CALL_LIMIT=20;
export async function verifyIdentity(idToken,clientId,nonce,keyset=jwks){
 const {payload}=await jwtVerify(idToken,keyset,{issuer:ISSUER,audience:clientId,algorithms:['RS256'],requiredClaims:['sub','exp','nonce']});
 if(typeof payload.sub!=='string'||!payload.sub||payload.nonce!==nonce||
    (Array.isArray(payload.aud)&&payload.aud.length>1&&payload.azp!==clientId)||
    (payload.azp!==undefined&&payload.azp!==clientId))fail('ChatGPT 身分驗證失敗。',401);
 return payload;
}
export function makeAuthorization({hostId,port,profile,playerId,now=Date.now()}){
 const redirectUri='http://127.0.0.1:'+port+'/auth/callback';
 const pending={state:random(),nonce:random(),verifier:random(),redirectUri,profile,playerId,expires:now+10*60000};
 const u=new URL(ISSUER+'/api/accounts/authorize');
 u.search=new URLSearchParams({client_id:profile?.clientId??INITIAL_CLIENT,ext_agent_host_id:hostId,response_type:'code',
  redirect_uri:redirectUri,scope:SCOPES,resource:RESOURCE,state:pending.state,nonce:pending.nonce,
  code_challenge_method:'S256',code_challenge:digest(pending.verifier,'base64url')}).toString();
 if(!profile)u.searchParams.set('agent_name_hint','Token Territory Taiwan');
 return {pending,url:u.toString()};
}
export function validateCallback(pending,params,now=Date.now()){
 if(!pending||pending.expires<now||params.getAll('state').length!==1||params.get('state')!==pending.state)fail('授權已過期或狀態不符，請重新登入。',401);
 if(params.has('iss')&&params.get('iss')!==ISSUER)fail('無效的授權來源。',401);
 if(params.has('error'))return {denied:true};
 const incoming=params.get('client_id'),clientId=pending.profile?.clientId??incoming;
 if(!clientId||clientId===INITIAL_CLIENT||!/^oaiapp_[A-Za-z0-9_-]+$/.test(clientId)||
    (incoming&&incoming!==clientId)||params.getAll('client_id').length>1||
    params.getAll('code').length!==1||!params.get('code'))fail('授權註冊不完整或帳號不符。',401);
 return {clientId,code:params.get('code')};
}
function tokenRecord(data,prior){
 const scope=data.scope??prior?.scope;
 if(!scopesOk(scope))fail('未授予 ChatGPT 方案使用權限，請重新授權。',403);
 if(typeof data.access_token!=='string'||!data.access_token||String(data.token_type).toLowerCase()!=='bearer'||
    !Number.isFinite(data.expires_in)||data.expires_in<=0)fail('授權回應不完整，請重新登入。',502);
 return {accessToken:data.access_token,refreshToken:data.refresh_token??prior?.refreshToken,
  scope,expires:Date.now()+data.expires_in*1000};
}
async function limitedFetch(fetcher,url,options={},timeout=20000){
 try{return await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(timeout)})}
 catch{fail('無法連線至 OpenAI 或請求逾時，請稍後重試。',502)}
}
async function responseJSON(r,what){
 if(!r.ok){
  if(r.status===401||r.status===403)fail('ChatGPT 授權失效或方案不支援，請重新授權。',401);
  if(r.status===429)fail('ChatGPT 用量已達限制，請查看 Manage usage。',429);
  fail(what+'失敗，請稍後再試。',502);
 }
 try{return await r.json()}catch{fail(what+'回應格式異常。',502)}
}
export function completedUsage(resp){
 const u=resp?.usage;
 if(typeof resp?.id!=='string'||!resp.id||resp.id.length>200||
    (resp.status!==undefined&&resp.status!=='completed')||!u||
    ![u.input_tokens,u.output_tokens,u.total_tokens].every(int)||
    u.input_tokens+u.output_tokens!==u.total_tokens)fail('回應缺少有效 Token 統計，未認列火力。',502);
 return {responseId:resp.id,input_tokens:u.input_tokens,output_tokens:u.output_tokens,total_tokens:u.total_tokens};
}
// Consume SSE until provider-completed event. Do not estimate usage from text.
export async function readCompletedResponse(response){
 if(!response.ok){await responseJSON(response,'AI 請求');}
 if(!response.body||!String(response.headers.get('content-type')).includes('text/event-stream'))fail('AI 未返回有效事件串流。',502);
 const decoder=new TextDecoder();let buffer='',text='',completed=null,bytes=0;
 function frame(raw){
  const data=raw.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n');
  if(!data||data==='[DONE]')return;
  let e;try{e=JSON.parse(data)}catch{fail('AI 事件格式異常，未認列火力。',502)}
  if(['response.failed','response.incomplete','error'].includes(e.type))fail('AI 回應未完成，未認列火力；方案可能已消耗部分用量。',502);
  if(e.type==='response.output_text.delta'&&typeof e.delta==='string')text=(text+e.delta).slice(0,60000);
  if(e.type==='response.completed'){
   if(completed)fail('重複完成事件，未認列火力。',502);
   completed=e.response;
  }
 }
 try{
  for await(const chunk of response.body){
   bytes+=chunk.byteLength;if(bytes>16*1024*1024)fail('AI 回應超過原型處理上限，未認列火力。',502);
   buffer+=decoder.decode(chunk,{stream:true});
   let match;while((match=/\r?\n\r?\n/.exec(buffer))){frame(buffer.slice(0,match.index));buffer=buffer.slice(match.index+match[0].length)}
  }
  buffer+=decoder.decode();if(buffer.trim())frame(buffer);
 }catch(e){if(e.status)throw e;fail('AI 串流中斷，未認列火力；方案可能已消耗部分用量。',502)}
 if(!completed)fail('沒有收到 AI 完成事件，未認列火力。',502);
 const usage=completedUsage(completed);
 if(!text)text=(Array.isArray(completed.output)?completed.output.flatMap(x=>x.type==='message'&&Array.isArray(x.content)?x.content:[]).filter(x=>x.type==='output_text'&&typeof x.text==='string').map(x=>x.text).join('\n'):'').slice(0,60000);
 return {...usage,text};
}
export function creditChatGPT(state,playerId,usage,model,{today=day(),cap=DAILY_CAP,multiplier=TOKEN_MULTIPLIER}={}){
 const player=state.game.players.find(p=>p.id===playerId);if(!player)fail('請先登入。',401);
 const {responseId,input_tokens,output_tokens,total_tokens}=usage;
 completedUsage({id:responseId,usage:{input_tokens,output_tokens,total_tokens}});
 const receipts=state.chatgptReceipts??{},key=digest(responseId);
 if(Object.hasOwn(receipts,key))return {state,event:null,credited:0,duplicate:true};
 const dkey=JSON.stringify([playerId,today]),used=state.game.daily[dkey]??0;
 const recognized=Math.min(total_tokens,Math.max(0,cap-used)),credited=Math.floor(recognized*multiplier);
 const event={id:randomUUID(),date:Date.now(),playerId,playerName:player.name,delta:total_tokens,credited,duplicate:0,
  details:[{date:today,tool:'chatgpt',model,added:recognized}],mock:false};
 const game={...state.game,daily:{...state.game.daily,[dkey]:used+recognized},
  players:state.game.players.map(p=>p.id===playerId?{...p,pool:p.pool+credited,synced:p.synced+recognized}:p),
  syncHistory:[event,...state.game.syncHistory].slice(0,150)};
 return {state:{...state,game,chatgptReceipts:{...receipts,[key]:today}},event,credited,duplicate:false};
}
export function checkPrompt(value){
 if(typeof value!=='string')fail('請輸入正常 AI 問題。');
 const prompt=value.trim(),normalized=prompt.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
 if(prompt.length<2||prompt.length>2000)fail('請輸入 2–2,000 字的正常 AI 問題。');
 if(/(.)\1{19,}/u.test(normalized)||/(.{2,40})\1{9,}/u.test(normalized))fail('重複字元或片段過多，請使用正常指令。');
 return {prompt,hash:digest(normalized)};
}
export function createChatGPTService({fetcher=fetch,verify=verifyIdentity}={}){
 const pendingMap=new Map(),connections=new Map(),running=new Set();
 async function form(endpoint,fields){
  const r=await limitedFetch(fetcher,ISSUER+'/api/accounts/oauth/'+endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
  return r;
 }
 async function revokeToken(clientId,refreshToken){
  if(!refreshToken)return false;
  for(let attempt=0;attempt<2;attempt++){
   try{const r=await form('revoke',{token:refreshToken,token_type_hint:'refresh_token',client_id:clientId});if(r.ok)return true;if(r.status<500&&r.status!==429)return false}catch{}
   if(attempt===0)await new Promise(r=>setTimeout(r,300));
  }return false
 }
 async function access(playerId){
  const c=connections.get(playerId);if(!c)fail('請先授權 ChatGPT。',401);
  if(c.expires>Date.now()+60000)return c;
  if(!c.refreshToken){connections.delete(playerId);fail('授權已到期，請重新登入。',401)}
  if(!c.refreshing)c.refreshing=(async()=>{
   try{
    const r=await form('token',{grant_type:'refresh_token',client_id:c.clientId,refresh_token:c.refreshToken,resource:RESOURCE});
    const rec=tokenRecord(await responseJSON(r,'更新授權'),c);
    Object.assign(c,rec);return c;
   }catch(e){if(e.status===401||e.status===403)connections.delete(playerId);throw e}
   finally{delete c.refreshing}
  })();
  return c.refreshing;
 }
 async function list(playerId){
  const c=await access(playerId);
  const r=await limitedFetch(fetcher,RESOURCE+'/models',{headers:{Authorization:'Bearer '+c.accessToken}});
  const data=await responseJSON(r,'取得模型');
  if(!Array.isArray(data.models))fail('OpenAI 模型清單格式異常。',502);
  const models=data.models.filter(x=>x?.visibility==='list'&&typeof x.slug==='string'&&typeof x.display_name==='string').map(x=>({slug:x.slug,display_name:x.display_name}));
  c.models=models;return models;
 }
 return {
  start({hostId,port,profile,playerId}){
   for(const [k,p] of pendingMap)if(p.expires<Date.now())pendingMap.delete(k);
   if(pendingMap.size>=20)fail('授權嘗試過多，請稍後再試。',429);
   const {pending,url}=makeAuthorization({hostId,port,profile,playerId});pendingMap.set(pending.state,pending);return url;
  },
  async finish(params){
   const state=params.get('state'),pending=pendingMap.get(state);pendingMap.delete(state);
   const result=validateCallback(pending,params);if(result.denied)return {denied:true};
   const {clientId,code}=result;
   const r=await form('token',{grant_type:'authorization_code',client_id:clientId,code,code_verifier:pending.verifier,redirect_uri:pending.redirectUri,resource:RESOURCE});
   const data=await responseJSON(r,'授權');
   try{
    const token=tokenRecord(data);
    if(typeof data.id_token!=='string')fail('ChatGPT 身分驗證失敗。',401);
    let verified;try{verified=await verify(data.id_token,clientId,pending.nonce)}catch{fail('ChatGPT 身分驗證失敗。',401)}
    const subject=digest(ISSUER+'|'+verified.sub);
    if(pending.profile&&subject!==pending.profile.subject)fail('授權帳號與選擇的帳號不符。',401);
    const email=typeof verified.email==='string'&&verified.email.includes('@')?verified.email.split('@')[0].slice(0,2)+'•••@'+verified.email.split('@').pop():null;
    return {clientId,subject,label:email??'ChatGPT 帳號',playerId:pending.playerId,profile:pending.profile,token};
   }catch(e){await revokeToken(clientId,data.refresh_token);throw e}
  },
  async attach(playerId,result){
   const old=connections.get(playerId);
   if(old&&old.clientId!==result.clientId)await revokeToken(old.clientId,old.refreshToken);
   connections.set(playerId,{...result.token,clientId:result.clientId,label:result.label,models:null});
  },
  connected(playerId){return connections.has(playerId)},
  busy(playerId){return running.has(playerId)},
  async discard(result){return revokeToken(result.clientId,result.token.refreshToken)},
  async disconnect(playerId){
   if(running.has(playerId))fail('請等待目前 AI 回應完成再解除授權。',409);
   const c=connections.get(playerId);connections.delete(playerId);
   if(!c)return true;
   if(c.refreshing){try{await c.refreshing}catch{}}
   return revokeToken(c.clientId,c.refreshToken);
  },
  models:list,
  async infer(playerId,model,prompt){
   if(running.has(playerId))fail('已有 AI 請求處理中。',409);
   running.add(playerId);
   try{
    const c=await access(playerId);
    const models=c.models??await list(playerId);
    if(typeof model!=='string'||!models.some(m=>m.slug===model))fail('請選擇目前帳號提供的模型。');
    const r=await limitedFetch(fetcher,RESOURCE+'/responses',{method:'POST',headers:{Authorization:'Bearer '+c.accessToken,'Content-Type':'application/json',Accept:'text/event-stream'},
     body:JSON.stringify({model,store:false,stream:true,input:[{role:'user',content:prompt}]})},180000);
    return await readCompletedResponse(r);
   }finally{running.delete(playerId)}
  }
 };
}
