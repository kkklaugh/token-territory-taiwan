import {day, TEAMS} from '../../shared/rules.mjs';
import type {Game, Region} from './types';

export const regionFirepower=(region:Region)=>TEAMS.reduce((sum,team)=>sum+region.forces[team.id],0);

export function regionIntelligence(region:Region){
 const ranked=TEAMS.map(team=>({id:team.id,force:region.forces[team.id]})).sort((a,b)=>b.force-a.force);
 const leader=region.owner?ranked.find(t=>t.id===region.owner)!:ranked[0];
 const challenger=ranked.find(t=>t.id!==leader.id)!;
 return {region,total:regionFirepower(region),leader,challenger,gap:Math.max(0,leader.force-challenger.force),
  contested:!!region.owner&&leader.force>0&&challenger.force>0};
}

export function campaignIntelligence(game:Game, source:'live'|'mock', today=day()){
 const live=source==='live';
 const partialPlayers=(game.playerCount??game.players.length)>game.players.length;
 const todaySync=game.syncHistory.filter(e=>day(new Date(e.date))===today);
 const todayBattle=game.history.filter(e=>day(new Date(e.date))===today);
 // Snapshots contain at most 200 players, 30 battles and 20 sync events.
 // If the oldest returned record still belongs to today, totals can be lower bounds.
 const partialSync=game.syncHistory.length>=(live?20:150)&&todaySync.length===game.syncHistory.length;
 const partialBattle=game.history.length>=(live?30:300)&&todayBattle.length===game.history.length;
 const totalPopulation=game.regions.reduce((sum,r)=>sum+r.population,0);
 const armies=TEAMS.map(team=>{
  const players=game.players.filter(p=>p.team===team.id);
  const ids=new Set(players.map(p=>p.id));
  const reserve=players.reduce((sum,p)=>sum+p.pool,0);
  const deployed=game.regions.reduce((sum,r)=>sum+r.forces[team.id],0);
  const owned=game.regions.filter(r=>r.owner===team.id);
  const population=owned.reduce((sum,r)=>sum+r.population,0);
  return {...team,reserve,deployed,total:reserve+deployed,
   deploymentRate:reserve+deployed?deployed/(reserve+deployed):0,
   playerCount:players.length,territories:owned.length,population,
   populationRate:totalPopulation?population/totalPopulation:0,
   todaySupply:todaySync.filter(e=>ids.has(e.playerId)).reduce((sum,e)=>sum+e.credited,0)};
 });
 const reserve=armies.reduce((sum,a)=>sum+a.reserve,0),deployed=armies.reduce((sum,a)=>sum+a.deployed,0);
 const regions=game.regions.map(regionIntelligence);
 const hot=regions.filter(r=>r.total>0).sort((a,b)=>b.total-a.total||a.region.id.localeCompare(b.region.id)).slice(0,3);
 const contested=regions.filter(r=>r.contested).sort((a,b)=>a.gap-b.gap||b.total-a.total||a.region.id.localeCompare(b.region.id)).slice(0,3);
 return {armies,reserve,deployed,total:reserve+deployed,totalPopulation,partialPlayers,partialSync,partialBattle,
  regions,hot,contested,maxDeployed:Math.max(0,...regions.map(r=>r.total)),
  todaySupply:todaySync.reduce((sum,e)=>sum+e.credited,0),
  todayAttacks:todayBattle.filter(e=>e.outcome!=='reinforce').length,
  todaySteals:todayBattle.filter(e=>e.outcome==='steal').length,
  todayCaptures:todayBattle.filter(e=>e.outcome==='capture').length};
}
export type CampaignIntelligence=ReturnType<typeof campaignIntelligence>;

export type MapMode='territory'|'heat'|'conflict';
export function mapColor(region:Region,mode:MapMode,stats:CampaignIntelligence){
 const owner=TEAMS.find(t=>t.id===region.owner)?.color;
 if(mode==='territory')return owner??'#3a4651';
 if(mode==='conflict')return stats.contested.some(r=>r.region.id===region.id)?'#f0b569':owner??'#3a4651';
 const total=regionFirepower(region);
 if(!total||!stats.maxDeployed)return '#26343e';
 // Square root scale preserves the visibility of smaller garrisons.
 const strength=Math.sqrt(total/stats.maxDeployed);
 const low=[35,65,76],high=[91,231,189];
 return '#'+low.map((v,i)=>Math.round(v+(high[i]-v)*strength).toString(16).padStart(2,'0')).join('');
}
