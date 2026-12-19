import towns from '../data/townships.json';
import counties from '../data/counties.json';
import {TEAMS,emptyForces} from '../../shared/rules.mjs';
import type {Game,Region,Forces} from './types';

export const townshipRegions=towns as Omit<Region,'forces'>[];
export const countyNames=new Map(counties.map(c=>[c.id,c.name]));
export const regionName=(r:Pick<Region,'name'|'parent_id'>)=>r.parent_id?(countyNames.get(r.parent_id)??'')+r.name:r.name;
export const townsForCounty=(id:string)=>townshipRegions.filter(t=>t.parent_id===id);
const split=(value:number,count:number,index:number)=>Math.floor(value/count)+(index<value%count?1:0);

/** Migrate only sandbox state. Every army's garrison and the county neutral
 * defense sum are conserved. Remainder distributed by sorted official code.
 * Players, reserves, prior history and check-in records remain untouched. */
export function expandTownships(game:Game):Game{
 if(game.regions.length===368&&game.regions.every(r=>r.level==='township'))return game;
 if(game.regions.length!==22||game.regions.some(r=>r.level!=='county'))throw new Error('舊沙盒行政區資料無法遷移。');
 const regions:Region[]=[];
 for(const county of game.regions){
  const children=townsForCounty(county.id);if(!children.length)throw new Error('無法對應縣市行政區。');
  for(const [i,town] of children.entries()){
   const forces=emptyForces();
   for(const team of TEAMS)forces[team.id]=split(county.forces[team.id],children.length,i);
   const initial_defense=split(county.initial_defense,children.length,i);
   regions.push({...town,population:split(county.population,children.length,i),initial_defense,owner:county.owner,forces,
    current_defense:county.owner?forces[county.owner]:initial_defense});
  }
 }
 if(regions.length!==368)throw new Error('鄉鎮市區資料不完整。');
 return {...game,regions};
}
