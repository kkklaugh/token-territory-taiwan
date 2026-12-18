import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { getContributionRows, getInitialViewer, getHistoricalContributions, matchIdentity } from "./github.ts";
const origins = new Set(["https://token-territory-taiwan.vercel.app","https://token-territory-taiwan-uni-ser-vity.vercel.app"]);
Deno.serve(async (req) => {
 const origin=req.headers.get("origin")??"";
 const cors={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://token-territory-taiwan.vercel.app",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-region, x-supabase-api-version","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST"|| (origin&&!origins.has(origin)))return reply({error:"不允許此請求。"},405);
 try{
  const sb=Deno.env.get("SUPABASE_URL")!, key=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const jwt=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!jwt)return reply({error:"請先登入。"},401);
  const auth=createClient(sb,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+jwt}}});
  const {data:{user},error}=await auth.auth.getUser(jwt);
  if(error||!user||!["google","github"].includes(user.app_metadata.provider))return reply({error:"請先登入。"},401);
  const raw=await req.text();
  if(raw.length>2048)return reply({error:"請求過大。"},400);
  let body;try{body=JSON.parse(raw)}catch{return reply({error:"請求格式錯誤。"},400)}
  const token=body?.providerToken;
  if(typeof token!=="string"||!/^gh[ou]_[a-zA-Z0-9_]{20,200}$/.test(token)||Object.keys(body).length!==1)
   return reply({error:"請重新使用 GitHub 授權。"},400);
  if(!user.identities?.some(i=>i.provider==="github"))return reply({error:"請先綁定 GitHub 帳號。"},403);
  const {data:status,error:statusError}=await auth.rpc("tt_github_status");
  if(statusError)return reply({error:"讀取補給狀態失敗，請稍後重試。"},502);
  if(status?.lastSync&&Date.now()-Date.parse(status.lastSync)<30000)return reply({error:"請等待 30 秒再同步。"},429);
  const now=new Date();
  let result:{githubId:string;login:string;rows:{date:string;commits:number;prs:number}[]};
  let history:{date:string;commits:number;prs:number}|null=null;
  if(!status?.initialImported){
   const first=await getInitialViewer(token,now);
   if(!matchIdentity(user.identities,first.githubId))return reply({error:"GitHub 授權與這個遊戲帳號不一致。"},403);
   history=await getHistoricalContributions(token,first);
   result={githubId:first.githubId,login:first.login,rows:[first.row]};
  }else{
   result=await getContributionRows(token,now);
   if(!matchIdentity(user.identities,result.githubId))return reply({error:"GitHub 授權與這個遊戲帳號不一致。"},403);
  }
  const admin=createClient(sb,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:credit,error:dbError}=await admin.rpc("tt_github_credit_v051",{p_user:user.id,p_github_id:result.githubId,p_login:result.login,p_rows:result.rows,p_history:history});
  if(dbError)return reply({error:dbError.code==="22023"?dbError.message:"火力入帳暫時失敗，請稍後重試。"},400);
  return reply({...credit,rows:result.rows});
 }catch(e){return reply({error:e instanceof Error&&e.message.startsWith("GitHub")?e.message:"同步暫時無法完成，請稍後再試。"},502);}
});
