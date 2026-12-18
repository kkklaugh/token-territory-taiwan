import {it,expect,describe} from 'vitest';
import {generateKeyPair,SignJWT} from 'jose';
import {createHash} from 'node:crypto';
import {createChatGPTService,makeAuthorization,validateCallback,verifyIdentity,readCompletedResponse,creditChatGPT,checkPrompt} from '../server/chatgpt.mjs';
import {createGame,day,syncUsage} from '../shared/rules.mjs';
const scope='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
function sse(usage={input_tokens:650,output_tokens:25,total_tokens:675},type='response.completed'){
 const encoded=new TextEncoder().encode('data: '+JSON.stringify({type:'response.output_text.delta',delta:'測試回覆'})+'\r\n\r\ndata: '+JSON.stringify({type,response:{id:'resp_test_1',status:'completed',usage}})+'\r\n\r\n');
 return new Response(new ReadableStream({start(controller){for(let i=0;i<encoded.length;i+=13)controller.enqueue(encoded.slice(i,i+13));controller.close()}}),{headers:{'Content-Type':'text/event-stream'}});
}
describe('ChatGPT authorization and actual response usage',()=>{
 it('PKCE, nonce, stable host and returning registration; callback rejects invalid state or wrong client',()=>{
  const initial=makeAuthorization({hostId:'urn:uuid:test',port:5173,playerId:'a'});
  const u=new URL(initial.url),p=initial.pending;
  expect(u.origin).toBe('https://auth.openai.com');expect(u.searchParams.get('client_id')).toBe('dynamic_agent_client');
  expect(u.searchParams.get('code_challenge')).toBe(createHash('sha256').update(p.verifier).digest('base64url'));
  expect(u.searchParams.get('nonce')).toBe(p.nonce);
  expect(u.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5173/auth/callback');
  const params=new URLSearchParams({state:p.state,code:'test',client_id:'oaiapp_test'});
  expect(validateCallback(p,params)).toEqual({clientId:'oaiapp_test',code:'test'});
  expect(()=>validateCallback(p,new URLSearchParams({state:'wrong'}))).toThrow();
  expect(validateCallback(p,new URLSearchParams({state:p.state,error:'access_denied'}))).toEqual({denied:true});
  const saved=makeAuthorization({hostId:'urn:uuid:test',port:5174,profile:{clientId:'oaiapp_test'}});
  expect(new URL(saved.url).searchParams.has('agent_name_hint')).toBe(false);
  expect(()=>validateCallback(saved.pending,new URLSearchParams({state:saved.pending.state,code:'test',client_id:'oaiapp_other'}))).toThrow();
 });
 it('verifies signed ID token issuer/audience/expiry and nonce',async()=>{
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const token=await new SignJWT({nonce:'nonce-test'}).setProtectedHeader({alg:'RS256'}).setSubject('test-user').setIssuer('https://auth.openai.com').setAudience('oaiapp_test').setExpirationTime('1h').sign(privateKey);
  expect((await verifyIdentity(token,'oaiapp_test','nonce-test',publicKey)).sub).toBe('test-user');
  await expect(verifyIdentity(token,'oaiapp_other','nonce-test',publicKey)).rejects.toThrow();
  await expect(verifyIdentity(token,'oaiapp_test','bad',publicKey)).rejects.toThrow();
 });
 it('parses fragmented real SSE shape; rejects missing or malformed completed totals and incomplete streams',async()=>{
  expect(await readCompletedResponse(sse())).toMatchObject({responseId:'resp_test_1',input_tokens:650,output_tokens:25,total_tokens:675,text:'測試回覆'});
  await expect(readCompletedResponse(sse({input_tokens:5,output_tokens:8,total_tokens:10}))).rejects.toThrow();
  await expect(readCompletedResponse(sse(undefined,'response.incomplete'))).rejects.toThrow();
  await expect(readCompletedResponse(new Response('data: {"type":"response.output_text.delta","delta":"x"}\n\n',{headers:{'Content-Type':'text/event-stream'}}))).rejects.toThrow();
 });
 it('OAuth exchange, scoped bearer model listing, store false, completed inference, and revocation with synthetic provider',async()=>{
  const calls=[];let grant=scope;
  const fetcher=async(url,options)=>{calls.push({url,options});
   if(url.endsWith('/token'))return Response.json({access_token:'synthetic-access',refresh_token:'synthetic-refresh',id_token:'synthetic-id',token_type:'Bearer',expires_in:3600,scope:grant});
   if(url.endsWith('/models'))return Response.json({models:[{slug:'gpt-test',display_name:'Test',visibility:'list'},{slug:'hidden',visibility:'hidden'}]});
   if(url.endsWith('/responses'))return sse();
   if(url.endsWith('/revoke'))return new Response('');
   throw Error('Unexpected URL');
  };
  const service=createChatGPTService({fetcher,verify:async()=>({sub:'uid',email:'test@example.com'})});
  const start=()=>new URL(service.start({hostId:'urn:uuid:test',port:5173,playerId:'a'}));
  const u=start(),params=new URLSearchParams({state:u.searchParams.get('state'),code:'fake',client_id:'oaiapp_test'});
  const auth=await service.finish(params);await service.attach('a',auth);
  expect(calls[0].options.body.get('client_id')).toBe('oaiapp_test');
  expect(calls[0].options.body.get('redirect_uri')).toBe('http://127.0.0.1:5173/auth/callback');
  await expect(service.finish(params)).rejects.toThrow();
  expect(await service.models('a')).toEqual([{slug:'gpt-test',display_name:'Test'}]);
  expect((await service.infer('a','gpt-test','Hello')).total_tokens).toBe(675);
  expect(JSON.parse(calls.at(-1).options.body)).toMatchObject({model:'gpt-test',store:false,stream:true,input:[{role:'user',content:'Hello'}]});
  expect(calls.at(-1).options.headers.Authorization).toBe('Bearer synthetic-access');
  expect(await service.disconnect('a')).toBe(true);
  expect(service.connected('a')).toBe(false);
  grant='openid profile';const denied=start();
  await expect(service.finish(new URLSearchParams({state:denied.searchParams.get('state'),code:'fake',client_id:'oaiapp_test'}))).rejects.toThrow('權限');
 });
 it('server-only receipt dedupe, shared daily cap, CLI cannot claim ChatGPT source',()=>{
  let state={game:createGame([],[{id:'a',name:'A',team:'blue'},{id:'b',name:'B',team:'red'}])};
  const usage={responseId:'resp_test_1',input_tokens:650,output_tokens:25,total_tokens:675};
  const first=creditChatGPT(state,'a',usage,'gpt-test',{cap:600});
  expect(first.credited).toBe(600);expect(first.state.game.players[0].pool).toBe(600);
  const repeat=creditChatGPT(first.state,'b',usage,'gpt-test');
  expect(repeat.duplicate).toBe(true);expect(repeat.credited).toBe(0);
  expect(JSON.stringify(first.state)).not.toContain('resp_test_1');
  const row={date:day(),tool:'chatgpt',model:'gpt-test',device_id:'device-test',input_tokens:650,output_tokens:25,total_tokens:675};
  expect(()=>syncUsage(state.game,'a',[row])).toThrow();
  expect(checkPrompt(' HELLO   WORLD ').hash).toBe(checkPrompt('hello world').hash);
  expect(()=>checkPrompt('x'.repeat(200))).toThrow();
 });
});
