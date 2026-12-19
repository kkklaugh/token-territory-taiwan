import {useEffect,useRef,useState} from 'react';
import type {CampaignIntelligence} from '../game/intelligence';
import {regionName} from '../game/townships';
import {teamInfo} from '../../shared/rules.mjs';

const fmt=(v:number)=>v.toLocaleString('en-US');
const percent=(v:number)=>Math.round(v*100)+'%';

function AnimatedNumber({value,partial=false,available=true}:{value:number;partial?:boolean;available?:boolean}){
 const [display,setDisplay]=useState(value);
 const previous=useRef(value);
 useEffect(()=>{
  const start=previous.current;
  if(!available||start===value||matchMedia('(prefers-reduced-motion: reduce)').matches){previous.current=value;setDisplay(value);return;}
  let frame=0;const began=performance.now();
  const step=(now:number)=>{
   const p=Math.min(1,(now-began)/360);
   const next=Math.round(start+(value-start)*(1-(1-p)**3));
   previous.current=next;setDisplay(next);
   if(p<1)frame=requestAnimationFrame(step);
  };
  frame=requestAnimationFrame(step);
  return ()=>cancelAnimationFrame(frame);
 },[value,available]);
 return <span className="intel-number" title={available?(partial?'至少 ':'')+fmt(value):'尚未載入'}>{available?(partial?'≥':'')+fmt(display):'—'}</span>;
}

export function ArmyIntelligence({stats,available}:{stats:CampaignIntelligence;available:boolean}){
 return <section className="intel-rail army-intel" aria-label="四軍軍力">
  <header className="intel-heading"><h3>四軍軍力</h3><span>FP</span></header>
  <div className="army-intel-grid">{stats.armies.map(a=><article className="army-intel-card" key={a.id} style={{'--army-color':a.color} as React.CSSProperties}>
   <div className="army-intel-title"><i/><strong>{a.name}</strong><span>{available?(stats.partialPlayers?'≥':'')+a.playerCount+' 人':'—'} · {available?a.territories:'—'} 地</span></div>
   <div className="army-intel-numbers">
    <div><span>後備軍</span><strong><AnimatedNumber value={a.reserve} partial={stats.partialPlayers} available={available}/></strong></div>
    <div><span>部署軍</span><strong className="deployed-value"><AnimatedNumber value={a.deployed} available={available}/></strong></div>
   </div>
   <div className="army-intel-total"><span>總軍力</span><b><AnimatedNumber value={a.total} partial={stats.partialPlayers} available={available}/></b></div>
   <div className="deployment-meter" title={stats.partialPlayers?'依已載入玩家估算的上限':'部署軍 / 總軍力'}><i style={{width:(available?a.deploymentRate*100:0)+'%'}}/></div>
   <div className="army-intel-foot"><span>部署率 {available?(stats.partialPlayers?'≤':'')+percent(a.deploymentRate):'—'}</span><span title="今日入帳，含首次歷史補給">今日 +<AnimatedNumber value={a.todaySupply} partial={stats.partialSync||stats.partialPlayers} available={available}/></span></div>
  </article>)}</div>
  {stats.partialPlayers&&<p className="intel-note">玩家名冊部分載入；後備軍等為下限。</p>}
 </section>
}

export function StrategyIntelligence({stats,available,selected,onSelect}:{stats:CampaignIntelligence;available:boolean;selected:string;onSelect:(id:string)=>void}){
 const popNeutral=Math.max(0,1-stats.armies.reduce((sum,a)=>sum+a.populationRate,0));
 const territories=stats.regions.length;
 const territoryNeutral=Math.max(0,territories-stats.armies.reduce((sum,a)=>sum+a.territories,0));
 return <section className="intel-rail strategy-intel" aria-label="戰略情報">
  <header className="intel-heading"><h3>戰略情報</h3><span>全台</span></header>
  <div className="intel-overview">
   <span>全台總軍力</span><strong><AnimatedNumber value={stats.total} partial={stats.partialPlayers} available={available}/> <small>FP</small></strong>
   <div className="intel-overview-split"><span>後備 <b><AnimatedNumber value={stats.reserve} partial={stats.partialPlayers} available={available}/></b></span><span>部署 <b><AnimatedNumber value={stats.deployed} available={available}/></b></span></div>
  </div>
  <div className="intel-group">
   <div className="intel-label">軍力占比{stats.partialPlayers?'（已載入）':''}<span>總軍力</span></div>
   <div className="intel-stack">{available&&stats.armies.map(a=><i key={a.id} style={{width:(stats.total?a.total/stats.total*100:0)+'%',background:a.color}} title={a.name+' '+percent(stats.total?a.total/stats.total:0)}/>)}</div>
   <div className="intel-comparison">
    {stats.armies.map(a=><span key={a.id} style={{color:a.color}}><i style={{background:a.color}}/>{a.name.slice(0,-1)} {available?percent(stats.total?a.total/stats.total:0):'—'}</span>)}
   </div>
   <div className="intel-label">領土控制率<span>行政區數</span></div>
   <div className="intel-stack territory-stack">{available&&<>{stats.armies.map(a=><i key={a.id} style={{width:(territories?a.territories/territories*100:0)+'%',background:a.color}} title={a.name+' '+percent(territories?a.territories/territories:0)}/>)}<i style={{width:(territories?territoryNeutral/territories*100:0)+'%',background:'#52616d'}} title={'中立 '+territoryNeutral+' 地'}/></>}</div>
   <div className="intel-label population-label">人口控制率<span>{territories===368?'估算':'領土 / 人口'}</span></div>
   <div className="intel-stack population-stack">{available&&<>{stats.armies.map(a=><i key={a.id} style={{width:a.populationRate*100+'%',background:a.color}} title={a.name+' '+percent(a.populationRate)}/>)}<i style={{width:popNeutral*100+'%',background:'#52616d'}} title={'中立 '+percent(popNeutral)}/></>}</div>
   <div className="intel-comparison population-comparison">{stats.armies.map(a=><span key={a.id} title={a.name+' 領土 / 人口'} style={{color:a.color}}><i style={{background:a.color}}/>{available?percent(territories?a.territories/territories:0):'—'} / {available?percent(a.populationRate):'—'}</span>)}<span><i style={{background:'#52616d'}}/>{available?percent(territories?territoryNeutral/territories:0):'—'} / {available?percent(popNeutral):'—'}</span></div>
  </div>
  <div className="intel-group hot-group"><div className="intel-label">熱門戰區<span>總駐軍</span></div>
   {available&&stats.hot.length?stats.hot.map(r=><button key={r.region.id} className={'intel-region '+(selected===r.region.id?'selected':'')} onClick={()=>onSelect(r.region.id)}><span><i style={{background:teamInfo(r.region.owner)?.color??'#52616d'}}/>{regionName(r.region)}</span><b>{fmt(r.total)} FP</b></button>):<p className="intel-empty">{available?'尚無駐軍':'等待戰局同步'}</p>}
  </div>
  <div className="intel-group conflict-group"><div className="intel-label">激戰區域<span>領先差額</span></div>
   {available&&stats.contested.length?stats.contested.map(r=><button key={r.region.id} className={'intel-region '+(selected===r.region.id?'selected':'')} onClick={()=>onSelect(r.region.id)} title={(teamInfo(r.leader.id)?.name??'')+' / '+(teamInfo(r.challenger.id)?.name??'')}><span><i className="conflict-dot"/>{regionName(r.region)}</span><b>{fmt(r.gap)} FP</b></button>):<p className="intel-empty">{available?'尚無雙軍交鋒':'等待戰局同步'}</p>}
  </div>
  <div className="intel-group today-group"><div className="intel-label">今日戰況<span>臺灣時間</span></div>
   <div className="today-supply"><span>新增軍火</span><b>+<AnimatedNumber value={stats.todaySupply} partial={stats.partialSync} available={available}/> FP</b></div>
   <div className="today-battles"><span>進攻 <b><AnimatedNumber value={stats.todayAttacks} partial={stats.partialBattle} available={available}/></b></span><span>易主 <b><AnimatedNumber value={stats.todaySteals} partial={stats.partialBattle} available={available}/></b></span><span>新佔 <b><AnimatedNumber value={stats.todayCaptures} partial={stats.partialBattle} available={available}/></b></span></div>
   {(stats.partialSync||stats.partialBattle)&&<p className="intel-note">≥ 僅計已載入的今日紀錄</p>}
  </div>
 </section>
}
