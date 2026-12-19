// Shared, deterministic rules for browser sandbox and authoritative server.
export const DAILY_CAP=250_000;
export const TOKEN_MULTIPLIER=1;
export const day=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const TEAMS=[
 {id:'blue',name:'國冥軍',color:'#4d9cff'},
 {id:'green',name:'民禁軍',color:'#4cd6a9'},
 {id:'white',name:'冥眾軍',color:'#f1f2f4'},
 {id:'red',name:'共殘軍',color:'#f48383'}
];
export const randomTeam=()=>TEAMS[Math.floor(Math.random()*TEAMS.length)].id;
export const emptyForces=()=>({blue:0,green:0,white:0,red:0});
export const teamInfo=id=>TEAMS.find(t=>t.id===id);
export function makePlayer(player){const team=teamInfo(player.team)?.id??randomTeam();return {...player,team,color:teamInfo(team).color};}
export function createGame(regions,players=[]){
 return {version:3,regions:regions.map(r=>({...r,owner:null,current_defense:r.initial_defense,forces:emptyForces()})),players:players.map(p=>({...makePlayer(p),pool:0,synced:0})),history:[],baselines:{},daily:{},syncHistory:[]};
}
// Existing v1 game: preserve pools, history and current garrisons. Previously spent failed attacks cannot be reconstructed.
export function migrateGame(game){
 if(game.version===3)return game;
 if(game.version===2)return {...game,version:3,regions:game.regions.map(r=>({...r,forces:{...emptyForces(),...r.forces}}))};
 const players=game.players.map(makePlayer);
 const teamOf=id=>players.find(p=>p.id===id)?.team??null;
 const regions=game.regions.map(r=>{const owner=teamOf(r.owner);return {...r,owner,forces:{...emptyForces(),...(owner?{[owner]:r.current_defense}:{})},current_defense:owner?r.current_defense:r.initial_defense}});
 return {...game,version:3,players,regions,history:game.history.map(h=>({...h,team:teamOf(h.playerId),previousOwner:teamOf(h.previousOwner),legacy:true}))};
}
// Sandbox township front-line rules. Effective garrison (not raw spend) determines ownership.
export function attackConditions(region,team,regions=[]){
 const byTeam=!!teamInfo(team),friendly=byTeam&&region.owner===team;
 const base=friendly?1:Math.max(1,(region.owner?region.current_defense+1:region.initial_defense)-(byTeam?(region.forces[team]??0):0));
 const adjacent=(region.neighbors??[]).map(id=>regions.find(r=>r.id===id)).filter(Boolean);
 const allied=adjacent.filter(r=>r.owner===team&&byTeam).length;
 const enemies=adjacent.filter(r=>r.owner&&r.owner!==team&&byTeam).length;
 const neutral=adjacent.length-allied-enemies;
 const modifier=!byTeam||friendly||region.level!=='township'?'normal':allied?'support':adjacent.length&&enemies===adjacent.length?'encircled':'normal';
 const [numerator,denominator]=modifier==='support'?[5,4]:modifier==='encircled'?[1,2]:[1,1];
 const required=Number((BigInt(base)*BigInt(denominator)+BigInt(numerator)-1n)/BigInt(numerator));
 return {base,required,modifier,numerator,denominator,allied,enemies,neutral,total:adjacent.length};
}
export function effectiveDeployment(amount,conditions){
 if(!Number.isSafeInteger(amount)||amount<0)return 0;
 const result=BigInt(amount)*BigInt(conditions.numerator)/BigInt(conditions.denominator);
 if(result>BigInt(Number.MAX_SAFE_INTEGER))throw Error('部署軍力超過上限。');
 return Number(result);
}
export function neededFirepower(region,team,regions=[]){return attackConditions(region,team,regions).required;}

const fail=(msg)=>{throw new Error(msg)};
const integer=(x)=>Number.isSafeInteger(x)&&x>=0;
const short=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n;
export function normalizeRows(raw,today=day()){
 if(!Array.isArray(raw)||raw.length<1||raw.length>300)fail('需提供 1–300 筆每日統計。');
 return raw.map(r=>{
  if(!r||typeof r!=='object'||Array.isArray(r))fail('統計格式不正確。');
  const allowed=['date','tool','model','input_tokens','output_tokens','total_tokens','device_id','session_hash'];
  if(Object.keys(r).some(k=>!allowed.includes(k)))fail('資料含非允許欄位（可能包含敏感內容），已拒絕。');
  const {date,tool,model,input_tokens,output_tokens,total_tokens}=r;
  const device_id=r.device_id??r.session_hash;
  const lower=day(new Date(new Date(today+'T12:00:00+08:00').getTime()-6*86400000));
  if(!short(date,10)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date<lower||date>today)fail('日期需為最近七天（臺灣時區）。');
  if(!['codex','claude-code','gemini-cli','mock'].includes(tool)||!short(model,100)||!/^[a-zA-Z0-9._:/-]+$/.test(model))fail('工具或模型名稱無效。');
  if(!short(device_id,128)||!/^[a-zA-Z0-9_-]{8,128}$/.test(device_id))fail('裝置識別碼格式錯誤。');
  if(![input_tokens,output_tokens,total_tokens].every(integer)||input_tokens+output_tokens!==total_tokens||total_tokens>1e10)fail('Token 必須為非負整數，且 input + output = total。');
  return {date,tool,model,device_id,input_tokens,output_tokens,total_tokens};
 });
}
export function syncUsage(game,playerId,raw,{mock=false,today=day(),cap=DAILY_CAP,multiplier=TOKEN_MULTIPLIER}={}){
 const player=game.players.find(p=>p.id===playerId);if(!player)fail('請先登入。');
 const rows=normalizeRows(raw,today);const baselines={...game.baselines},daily={...game.daily};
 let delta=0,duplicate=0;const details=[];
 for(const r of rows){
  if(!mock&&r.tool==='mock')fail('正式火力池不接受模擬資料。');
  const key=JSON.stringify([playerId,r.device_id,r.date,r.tool,r.model]);
  const old=baselines[key]??0,increment=Math.max(0,r.total_tokens-old);
  if(increment===0){duplicate++;continue;}
  const dkey=JSON.stringify([playerId,r.date]);const sum=(daily[dkey]??0)+increment;
  if(sum>cap)fail('超過單日增量上限 '+cap.toLocaleString()+' Token，整批未認列。');
  daily[dkey]=sum;baselines[key]=r.total_tokens;delta+=increment;
  details.push({date:r.date,tool:r.tool,model:r.model,added:increment});
 }
 const credited=Math.floor(delta*multiplier);
 const event={id:globalThis.crypto.randomUUID(),date:Date.now(),playerId,playerName:player.name,delta,credited,duplicate,details,mock};
 const next={...game,baselines,daily,players:game.players.map(p=>p.id===playerId?{...p,pool:p.pool+credited,synced:p.synced+delta}:p),syncHistory:[event,...game.syncHistory].slice(0,150)};
 return {game:next,event};
}
export function deploy(game,playerId,regionId,amount){
 const player=game.players.find(p=>p.id===playerId),region=game.regions.find(r=>r.id===regionId);
 if(!player||!region||!teamInfo(player.team))fail('找不到玩家或行政區。');
 if(!integer(amount)||amount<=0)fail('請投入正整數火力。');
 if(amount>player.pool)fail('火力池不足。');
 const team=player.team,friendly=region.owner===team,forces={...region.forces};
 const ownBefore=forces[team],conditions=attackConditions(region,team,game.regions),required=conditions.required;
 const deployedAmount=effectiveDeployment(amount,conditions);
 if(deployedAmount<1)fail('投入火力不足以形成駐軍。');
 forces[team]+=deployedAmount;if(!integer(forces[team]))fail('防禦值超過上限。');
 const win=friendly||amount>=required;
 const owner=win?team:region.owner;
 const outcome=friendly?'reinforce':win?(region.owner?'steal':'capture'):'fail';
 const after=owner?forces[owner]:region.initial_defense;
 const event={id:globalThis.crypto.randomUUID(),date:Date.now(),regionId,regionName:(region.parent_name??'')+region.name,playerId,playerName:player.name,team,previousOwner:region.owner,outcome,amount,deployedAmount,tacticalModifier:conditions.modifier,threshold:required,defenseBefore:region.current_defense,defenseAfter:after,poolAfter:player.pool-amount,gap:friendly?0:amount-required,teamBefore:ownBefore,teamAfter:forces[team],ownerAfter:owner,forces:{...forces}};
 const next={...game,players:game.players.map(p=>p.id===playerId?{...p,pool:p.pool-amount}:p),regions:game.regions.map(r=>r.id===regionId?{...r,forces,owner,current_defense:after}:r),history:[event,...game.history].slice(0,300)};
 return {game:next,event};
}
export function publicGame(game){const {baselines,daily,...visible}=game;return visible;}
