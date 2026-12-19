import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import type {Game,Battle,ProfileClaim,GitHubStatus,GitHubResult,CheckinStatus,CheckinResult} from './types';
export const cloudMode=location.protocol==='https:'||import.meta.env.VITE_TERRITORY_CLOUD==='1';
let clientPromise:Promise<SupabaseClient>|null=null;
let googleEnabled:boolean|null=null,githubEnabled:boolean|null=null;
export async function cloudClient(){
 if(!clientPromise)clientPromise=(async()=>{
  const response=await fetch('/api/config',{cache:'no-store'});const cfg=await response.json();
  if(!response.ok||typeof cfg.url!=='string'||typeof cfg.key!=='string')throw Error('正式戰局尚未設定 Supabase，請先使用沙盒。');
  googleEnabled=typeof cfg.googleEnabled==='boolean'?cfg.googleEnabled:null; githubEnabled=typeof cfg.githubEnabled==='boolean'?cfg.githubEnabled:null;
  return createClient(cfg.url,cfg.key,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
 })();
 try{return await clientPromise;}catch(e){clientPromise=null;throw e;}
}
async function rpc<T>(name:string,args?:Record<string,unknown>):Promise<T>{
 const client=await cloudClient();const {data,error}=await client.rpc(name,args);
 if(error){
  const msg=error.message??'';
  if(error.code==='28000'||error.code==='42501'||error.code==='PGRST301')throw Error('請使用 GitHub 或 Google 帳號登入。');
  if(error.code==='22023')throw Error(msg);
  throw Error('雲端戰局暫時無法完成操作，請稍後再試。');
 }
 return data as T;
}
export const cloud={
 async signIn(){
  const c=await cloudClient();
  if(googleEnabled===false)throw Error('Google 登入尚未啟用，請先使用沙盒。');
  const {error}=await c.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/',queryParams:{prompt:'select_account'}}});
  if(error)throw Error('Google 登入尚未啟用或暫時無法使用，請稍後再試。');
 },
 async signInGithub(link=false){
  const c=await cloudClient();
  if(githubEnabled===false)throw Error('GitHub 登入尚未啟用。');
  const options={redirectTo:location.origin+'/?github=1',scopes:'read:user user:email'};
  const {error}=link?await c.auth.linkIdentity({provider:'github',options}):await c.auth.signInWithOAuth({provider:'github',options});
  if(error)throw Error(link?'GitHub 綁定未完成，請確認帳號或管理員是否啟用身分連結。':'GitHub 登入未完成，請稍後再試。');
 },
 async githubIdentity(){const c=await cloudClient();const {data:{user}}=await c.auth.getUser();const {data:{session}}=await c.auth.getSession();
  return {linked:!!user?.identities?.some(i=>i.provider==='github'),hasToken:/^gh[ou]_/.test(session?.provider_token??'')};
 },
 checkinStatus:()=>rpc<CheckinStatus>('tt_checkin_status'),
 checkin:()=>rpc<CheckinResult>('tt_checkin'),
 githubStatus:()=>rpc<GitHubStatus|null>('tt_github_status'),
 async githubSync(){
  const c=await cloudClient();const {data:{session}}=await c.auth.getSession();
  const token=session?.provider_token;
  if(!session||!token||!/^gh[ou]_/.test(token))throw Error('請重新使用 GitHub 授權。');
  const {data,error}=await c.functions.invoke<GitHubResult>('github-sync',{body:{providerToken:token}});
  if(error){let message='GitHub 同步暫時無法完成。';try{if(error.context instanceof Response){const body=await error.context.json();if(typeof body.error==='string')message=body.error}}catch{}throw Error(message)}
  if(!data)throw Error('GitHub 未回傳同步結果。');return data;
 },
 async state(){
  const c=await cloudClient();const {data:{session},error}=await c.auth.getSession();
  if(error||!session)throw Error('請使用 GitHub 或 Google 帳號登入。');
  return rpc<{me:string;game:Game}>('tt_state');
 },
 profile:()=>rpc<ProfileClaim|null>('tt_profile_state'),
 requestProfile:(handle:string,date:string)=>rpc<ProfileClaim>('tt_profile_request',{p_handle:handle,p_date:date}),
 cancelProfile:()=>rpc<ProfileClaim|null>('tt_profile_cancel'),
 token:()=>rpc<{token:string;expires:number}>('tt_issue_token'),
 async logout(){
  const c=await cloudClient();let revoked=true;
  const {error}=await c.auth.signOut({scope:'local'});if(error)throw Error('登出未完成，請重試。');
  return {ok:true,revoked};
 },
 deploy:(regionId:string,amount:number)=>rpc<{game:Game;event:Battle}>('tt_deploy',{p_region:regionId,p_amount:amount,p_request:crypto.randomUUID()}),
 async watch(onUpdate:()=>void,onStatus:(live:boolean)=>void){
  const c=await cloudClient();
  const channel=c.channel('territory-public-revision').on('postgres_changes',{event:'UPDATE',schema:'public',table:'tt_revision'},onUpdate).subscribe(status=>{
    onStatus(status==='SUBSCRIBED');if(status==='SUBSCRIBED')onUpdate();
  });
  return ()=>{void c.removeChannel(channel);};
 },
 async config(){await cloudClient();return {googleEnabled,githubEnabled};}
};
