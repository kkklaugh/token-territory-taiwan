// Sandbox-only helper; live credit is always verified and computed by PostgreSQL.
export const COMMIT_FP=100, PR_FP=500, GITHUB_CAP=10000;
export const sandboxInitialKey=playerId=>JSON.stringify([playerId,'github-initial']);
export function sandboxInitialPending(game,playerId){return !Object.hasOwn(game.baselines??{},sandboxInitialKey(playerId));}
// Daily sign-in FP must never reduce the independent one-time GitHub reward.
export function sandboxPriorGithubCredit(game,playerId){
 const signed=Object.entries(game.checkinDays??{}).reduce((sum,[k,v])=>{try{return sum+(JSON.parse(k)[0]===playerId?v.credited:0)}catch{return sum}},0);
 return Math.max(0,(game.players.find(p=>p.id===playerId)?.synced??0)-signed);
}
export function simulateGithub(game,playerId,commits,prs){
 if(![commits,prs].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000)||commits+prs<0)throw Error('請輸入有效的 Commit／PR 正整數。');
 const player=game.players.find(p=>p.id===playerId);if(!player)throw Error('請先選擇玩家。');
 const date=new Date().toISOString().slice(0,10),key=JSON.stringify([playerId,date,'github-sandbox']);
 const initial=sandboxInitialPending(game,playerId),priorCredit=initial?sandboxPriorGithubCredit(game,playerId):0,gross=commits*COMMIT_FP+prs*PR_FP;
 const before=game.daily?.[key]??0,credited=initial?Math.max(0,gross-priorCredit):Math.min(Math.max(0,GITHUB_CAP-before),gross);
 const event={id:crypto.randomUUID(),date:Date.now(),playerId,playerName:player.name,delta:credited,credited,duplicate:0,source:'github',initial,gross,priorCredit,commits,prs,details:[{date,tool:initial?'GitHub 歷史補給（沙盒）':'GitHub 每日補給（沙盒）',model:commits+' commits / '+prs+' PR',added:credited,commits,prs}],mock:true};
 return {event,game:{...game,baselines:{...game.baselines,[sandboxInitialKey(playerId)]:1},daily:{...game.daily,[key]:initial?0:before+credited},players:game.players.map(p=>p.id===playerId?{...p,pool:p.pool+credited,synced:p.synced+credited}:p),syncHistory:[event,...game.syncHistory].slice(0,150)}};
}
