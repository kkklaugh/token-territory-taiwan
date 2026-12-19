import {useState} from 'react';
import {shapes,project,labels,isInset} from '../data/map';
import type {Region,TeamId,Outcome} from '../game/types';
import {mapColor,regionFirepower,type MapMode,type CampaignIntelligence} from '../game/intelligence';
import {ArmyIntelligence,StrategyIntelligence} from './Intelligence';
import {TEAMS,teamInfo} from '../../shared/rules.mjs';
const fmt=(n:number)=>n.toLocaleString('en-US');
export type BattleFx={key:string;regionId:string;team:TeamId;amount:number;phase:'launch'|'impact';outcome?:Outcome;remote?:boolean};
export function TerritoryMap({regions,selected,onSelect,fx,stats,available}:{regions:Region[];selected:string;onSelect:(id:string)=>void;fx:BattleFx|null;stats:CampaignIntelligence;available:boolean}){
 const [hover,setHover]=useState<string|null>(null),r=regions.find(x=>x.id===hover);
 const [mode,setMode]=useState<MapMode>('territory'),[intel,setIntel]=useState<'auto'|'armies'|'strategy'|'none'>('auto');
 const toggleIntel=(next:'armies'|'strategy')=>setIntel(old=>old===next?'none':next);
 const selectIntelRegion=(id:string)=>{onSelect(id);setIntel(old=>old==='strategy'?'auto':old)};
 const center=fx?(isInset(fx.regionId)?({lienchiang:[90,170],kinmen:[90,306],penghu:[90,442]} as Record<string,number[]>)[fx.regionId]:project(labels[fx.regionId]?.p??[121,24])):null;
 const color=(owner:TeamId|null)=>teamInfo(owner)?.color??'#596775';
 return <section className="map-panel panel">
  <div className="map-heading"><div className="map-title"><div className="eyebrow"><span className="live-dot"/> 戰局地圖</div><h2>臺灣全域</h2></div><div className="map-tools">
   <div className="mode-switch map-mode-switch" aria-label="地圖顯示模式">{([['territory','領地'],['heat','軍力熱圖'],['conflict','戰況']] as const).map(([m,label])=><button type="button" key={m} aria-pressed={mode===m} className={mode===m?'on':''} onClick={()=>setMode(m)}>{label}</button>)}</div>
   <select aria-label="選擇行政區" className="map-select" value={selected} onChange={e=>onSelect(e.target.value)}>{regions.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
  </div></div>
  <div className="intel-layout" data-intel={intel}>
   <div className="intel-controls"><span>戰略情報</span><div className="intel-toggles"><button className="intel-army-toggle" aria-pressed={intel==='armies'} onClick={()=>toggleIntel('armies')}>四軍軍力</button><button className="intel-strategy-toggle" aria-pressed={intel==='strategy'} onClick={()=>toggleIntel('strategy')}>戰況統計</button>{intel!=='auto'&&intel!=='none'&&<button className="intel-close" onClick={()=>setIntel('none')} aria-label="收合戰略情報">收合 ×</button>}</div></div>
   <ArmyIntelligence stats={stats} available={available}/>
   <div className="map-stage" onMouseLeave={()=>setHover(null)}>
   <svg className="territory-map" viewBox="0 0 600 732" aria-label="台灣22縣市行政區互動地圖">
    <defs><pattern id="fine-grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#22303a" strokeWidth=".6"/></pattern><radialGradient id="map-glow"><stop stopColor="#253e40" stopOpacity=".32"/><stop offset="1" stopColor="#101a20" stopOpacity="0"/></radialGradient><filter id="select-glow"><feGaussianBlur stdDeviation="2.3" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <rect width="600" height="732" fill="url(#fine-grid)" opacity=".6"/><ellipse cx="374" cy="360" rx="260" ry="360" fill="url(#map-glow)"/>
    <g className="map-coordinate" aria-hidden="true"><text x="18" y="27">26° N</text><text x="18" y="715">22° N</text><text x="541" y="715">122° E</text><path d="M563 35v-21m-6 7 6-7 6 7" fill="none" stroke="currentColor"/><text x="559" y="49">N</text><text transform="translate(165 384) rotate(-75)" letterSpacing="5">TAIWAN STRAIT</text><text transform="translate(535 475) rotate(-72)" letterSpacing="4">PACIFIC OCEAN</text></g>
    {['lienchiang','kinmen','penghu'].map((id,i)=>{const item=regions.find(x=>x.id===id)!;return <g key={id} role="button" tabIndex={0} aria-label={item.name} onClick={()=>{onSelect(id);setHover(null)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(id)}}} onMouseEnter={()=>setHover(id)} className="inset"><rect x="30" y={111+i*136} width="120" height="110" rx="9" fill={selected===id?'#16322e':'#121d24'} stroke={selected===id?'#60dcb4':'#32404b'}/><text x="42" y={130+i*136} className="map-inset-label">{item.name}</text><text x="42" y={210+i*136} className="map-coordinate">{fmt(mode==='heat'?regionFirepower(item):item.current_defense)} FP</text></g>})}
    {shapes.map(s=>{const item=regions.find(x=>x.id===s.id)!;const owner=color(item.owner);const conflict=mode==='conflict'&&stats.contested.some(r=>r.region.id===item.id);return <path key={s.id} d={s.path} role="button" tabIndex={isInset(s.id)?-1:0} aria-label={item.name} aria-pressed={selected===s.id} onMouseEnter={()=>setHover(s.id)} onFocus={()=>setHover(s.id)} onBlur={()=>setHover(null)} onClick={()=>{onSelect(s.id);setHover(null)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(s.id)}}} fill={mapColor(item,mode,stats)} fillOpacity={mode==='territory'?(item.owner?0.78:selected===s.id?0.95:0.7):0.95} fillRule="evenodd" stroke={selected===s.id?'#e3ffe9':hover===s.id?'#c7d7de':conflict?'#ffd39b':mode==='heat'?'#779a9a':item.owner?owner:'#8998a2'} strokeWidth={selected===s.id?2.8:1} filter={selected===s.id?'url(#select-glow)':undefined} style={{'--hit-color':fx?color(fx.team):undefined} as React.CSSProperties} className={'region-shape '+(conflict?'region-contested ':'')+(fx?.regionId===s.id&&fx.phase==='impact'?'region-impact':'')}/>})}
    {Object.entries(labels).map(([id,l])=>{const item=regions.find(x=>x.id===id)!;const [x,y]=project(l.p),[dx,dy]=l.offset??[0,0];return <g key={id} className={'region-label '+(selected===id?'selected':'')} role="button" onClick={()=>{onSelect(id);setHover(null)}} onMouseEnter={()=>setHover(id)}>{l.offset&&Math.hypot(dx,dy)>27&&<path d={`M${x},${y} L${x+dx*.85},${y+dy}`} stroke={selected===id?'#dcffe8':'#71838b'} fill="none" strokeWidth=".9"/>}<circle cx={x} cy={y} r={selected===id?4:2.1} fill={selected===id?'#e2ffe8':item.owner?color(item.owner):'#9ea9ac'}/><text x={x+dx} y={y+dy-6} textAnchor="middle">{item.name}</text></g>})}
    {fx&&center&&<g key={fx.key+'-'+fx.phase} className={'tactical-fx '+fx.phase} transform={`translate(${center[0]} ${center[1]})`} style={{'--hit-color':color(fx.team)} as React.CSSProperties} pointerEvents="none">
     {fx.phase==='launch'?<><circle className="target-scan" r="28" fill="none" strokeDasharray="8 6"/><circle r="16" strokeWidth="1.4" fill="none"/><path className="deploy-line" d="M-130 75 Q-75 -40 0 0 M-100 -61 Q-65 -30 0 0 M-120 15 Q-45 60 0 0" fill="none" strokeWidth="2.4"/><path d="M-37 0H-23M23 0H37M0 -37V-23M0 23V37" fill="none" strokeWidth="2"/></>:<><circle className="blast-ring ring1" r="28" fill="none" strokeWidth="3"/><circle className="blast-ring ring2" r="22" fill="none" strokeWidth="2"/><circle className="blast-core" r="21" stroke="none"/>{[0,45,90,135,180,225,270,315].map(a=><path key={a} className="burst-ray" transform={`rotate(${a})`} d="M0 -16V-50" strokeWidth="2.1" strokeLinecap="round"/>)}<g className="impact-label" transform="translate(0 -37)"><rect x="-47" y="-19" width="94" height="24" rx="6" fill="#0b161f" strokeWidth="1"/><text textAnchor="middle" y="-3" fill="white" stroke="none" fontWeight="700" fontSize="12">+{fmt(fx.amount)} FP</text></g></>}
    </g>}
   </svg>
   {r&&!fx&&<div className="map-tooltip"><strong>{r.name}</strong><span>人口 {fmt(r.population)}</span><span>佔領者 {teamInfo(r.owner)?.name??'中立'}</span><span>領先 / 中立門檻 {fmt(r.current_defense)} FP</span><span>總駐軍 {fmt(regionFirepower(r))} FP</span>{TEAMS.map(t=><span key={t.id} style={{color:t.color}}>{t.name} {fmt(r.forces[t.id])} FP</span>)}</div>}
  </div>
   <StrategyIntelligence stats={stats} available={available} selected={selected} onSelect={selectIntelRegion}/>
  </div>
  <div className="map-footer">
   {mode==='heat'?<><span>軍力熱圖 · 各軍總駐軍</span><div className="heat-scale"/><span>0 – {fmt(stats.maxDeployed)} FP</span></>:<>{mode==='conflict'&&<span className="legend"><i className="conflict-dot"/>激戰區域（前 3）</span>}<span className="legend"><i style={{background:'#52616d'}}/>中立 {regions.filter(r=>!r.owner).length}</span>{TEAMS.map(t=><span className="legend" key={t.id}><i style={{background:t.color}}/>{t.name} {regions.filter(r=>r.owner===t.id).length}</span>)}</>}
   <span className="map-scale">離島分圖・非同比例</span>
  </div>
 </section>
}
