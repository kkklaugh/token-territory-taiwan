type Row={date:string;commits:number;prs:number};
type Viewer={databaseId:number;login:string;[key:string]:unknown};
type Interval={start:string;end:string};
const DAY=86400000;
export function utcDays(now:Date){
 return Array.from({length:7},(_,i)=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-6+i)).toISOString().slice(0,10));
}
export function matchIdentity(identities:readonly {provider:string;id?:string;identity_data?:Record<string,unknown>}[],githubId:string){
 return identities.some(i=>i.provider==="github"&&[i.id,i.identity_data?.sub,i.identity_data?.provider_id].some(v=>String(v)===githubId));
}
async function viewerQuery(token:string,query:string,fetcher=fetch):Promise<Viewer>{
 const resp=await fetcher("https://api.github.com/graphql",{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json","User-Agent":"Token-Territory-Taiwan"},body:JSON.stringify({query}),redirect:"error",signal:AbortSignal.timeout(20000)});
 if(!resp.ok)throw Error(resp.status===401?"GitHub 授權已失效，請重新登入。":resp.status===403||resp.status===429?"GitHub API 暫時受限，請晚點再試。":"GitHub 統計讀取失敗。");
 const data=await resp.json(),v=data?.data?.viewer;
 if(data?.errors?.length||!v||!Number.isSafeInteger(v.databaseId)||v.databaseId<=0||typeof v.login!=="string")throw Error("GitHub 無法提供完整貢獻統計，未入帳。");
 return v;
}
function counts(value:unknown,max=1000000){
 const v=value as {totalCommitContributions?:number;totalPullRequestContributions?:number}|null;
 const commits=v?.totalCommitContributions,prs=v?.totalPullRequestContributions;
 if(typeof commits!=="number"||typeof prs!=="number"||![commits,prs].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=max))throw Error("GitHub 貢獻統計不完整，未入帳。");
 return {commits,prs};
}
const collection=(name:string,start:string,end:string,extra="")=>name+': contributionsCollection(from:"'+start+'",to:"'+end+'"){totalCommitContributions totalPullRequestContributions '+extra+'}';
export async function getContributionRows(token:string,now=new Date(),fetcher=fetch){
 const dates=utcDays(now);
 const intervals=dates.map((date,i)=>{
  const start=date+"T00:00:00Z",end=new Date(Math.min(Date.parse(start)+DAY-1,now.getTime())).toISOString();
  return collection("d"+i,start,end);
 });
 const v=await viewerQuery(token,"query { viewer { databaseId login "+intervals.join(" ")+" } }",fetcher);
 const rows:Row[]=dates.map((date,i)=>({date,...counts(v["d"+i])}));
 return {githubId:String(v.databaseId),login:v.login,rows};
}
// Read identity and account age, plus current-day counts. contributionYears can include
// commits authored before account creation. Read every interval, not just the past year.
export async function getInitialViewer(token:string,now=new Date(),fetcher=fetch){
 const date=utcDays(now)[6],start=date+"T00:00:00Z";
 const v=await viewerQuery(token,"query { viewer { databaseId login createdAt "+collection("today",start,now.toISOString(),"contributionYears")+" } }",fetcher);
 const created=new Date(String(v.createdAt)),today=v.today as {contributionYears?:unknown};
 const years=today?.contributionYears;
 if(!Number.isFinite(created.getTime())||created>now||!Array.isArray(years)||!years.every(y=>Number.isInteger(y)&&y>=1970&&y<=now.getUTCFullYear()))throw Error("GitHub 無法提供完整歷史年份，未入帳。");
 const firstYear=Math.min(created.getUTCFullYear(),...years);
 return {githubId:String(v.databaseId),login:v.login,row:{date,...counts(today)},firstYear};
}
export function historicalIntervals(firstYear:number,day:string):Interval[]{
 const limit=Date.parse(day+"T00:00:00Z"),start=Date.UTC(firstYear,0,1);
 if(!Number.isFinite(start)||!Number.isFinite(limit)||start>limit||firstYear<1970)throw Error("GitHub 歷史日期不正確。");
 const out:Interval[]=[];
 for(let pos=start;pos<limit;){const next=Math.min(pos+365*DAY,limit);out.push({start:new Date(pos).toISOString(),end:new Date(next-1).toISOString()});pos=next}
 return out;
}
export async function getHistoricalContributions(token:string,first:{githubId:string;row:Row;firstYear:number},fetcher=fetch){
 const intervals=historicalIntervals(first.firstYear,first.row.date);
 // 3 queries in flight at most, each covering up to 4 non-overlapping 365-day ranges.
 // All ranges must succeed; no partial first-time credit.
 const batches=Array.from({length:Math.ceil(intervals.length/4)},(_,i)=>intervals.slice(i*4,i*4+4));
 let commits=0,prs=0;
 for(let p=0;p<batches.length;p+=3){
  const replies=await Promise.all(batches.slice(p,p+3).map(async batch=>{
   const v=await viewerQuery(token,"query { viewer { databaseId login "+batch.map((r,i)=>collection("h"+i,r.start,r.end)).join(" ")+" } }",fetcher);
   if(String(v.databaseId)!==first.githubId)throw Error("GitHub 帳號不一致，未入帳。");
   return batch.map((_,i)=>counts(v["h"+i],2147483647));
  }));
  for(const list of replies)for(const c of list){commits+=c.commits;prs+=c.prs;}
 }
 if(![commits,prs].every(x=>Number.isSafeInteger(x)&&x<=9999999999))throw Error("GitHub 歷史累積數值超出範圍。");
 return {date:first.row.date,commits,prs};
}
