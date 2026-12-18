// Runtime config: only the public URL and publishable/anon key are deliberately exposed.
export function cloudConfig(env=process.env){
 const url=env.SUPABASE_URL?.trim(),key=env.SUPABASE_PUBLISHABLE_KEY?.trim();
 if(!url||!key)return null;
 try{const u=new URL(url);if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co')||u.pathname!=='/'||u.search||u.hash||u.username||u.password)return null;
 if(!key.startsWith('sb_publishable_')&&!key.startsWith('eyJ'))return null;
 // Legacy JWT key must be anon, never a service role key.
 if(key.startsWith('eyJ')){const payload=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString());if(payload.role!=='anon')return null;}
 return {url:u.origin,key};}catch{return null;}
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
 if(req.method!=='GET'){res.statusCode=405;res.end(JSON.stringify({error:'Method not allowed'}));return;}
 const c=cloudConfig();if(!c){res.statusCode=503;res.end(JSON.stringify({error:'正式戰局尚未設定 Supabase，請使用沙盒。'}));return;}
 let googleEnabled=null,githubEnabled=null;try{const r=await fetch(c.url+'/auth/v1/settings',{headers:{apikey:c.key},signal:AbortSignal.timeout(4000),redirect:'error'});if(r.ok){const data=await r.json();if(typeof data.external?.google==='boolean')googleEnabled=data.external.google;if(typeof data.external?.github==='boolean')githubEnabled=data.external.github;}}catch{}
 res.statusCode=200;res.end(JSON.stringify({...c,googleEnabled,githubEnabled}));
}
