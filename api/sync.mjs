// Legacy CLI is intentionally offline: no unverified Token supply after v0.5.
export default function handler(req,res){
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','no-store');
 res.statusCode=410;
 res.end(JSON.stringify({error:'Token 同步已停用，請使用 GitHub 貢獻同步。'}));
}
