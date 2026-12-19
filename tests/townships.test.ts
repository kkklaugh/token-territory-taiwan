import {describe,expect,it} from 'vitest';
import {newMock,baseRegions} from '../src/game/local';
import {expandTownships,townshipRegions,townsForCounty} from '../src/game/townships';
import {attackConditions,deploy,TEAMS,effectiveDeployment,neededFirepower} from '../shared/rules.mjs';
import {getTownshipShapes} from '../src/data/map';
import {homeView,locateView,zoomAt} from '../src/components/useMapViewport';
import type {Region,TeamId} from '../src/game/types';

describe('township game data',()=>{
 it('contains 368 unique official town codes, 22 counties, and symmetric true land adjacency',()=>{
  expect(townshipRegions).toHaveLength(368);
  const ids=new Set(townshipRegions.map(r=>r.id));
  expect(ids.size).toBe(368);
  expect(new Set(townshipRegions.map(r=>r.parent_id)).size).toBe(22);
  expect(townshipRegions.reduce((n,r)=>n+r.neighbors!.length,0)).toBe(1920);
  for(const r of townshipRegions){
   expect(r.id).toMatch(/^t-\d{8}$/);
   expect(r.neighbors).not.toContain(r.id);
   for(const id of r.neighbors!){expect(ids.has(id)).toBe(true);expect(townshipRegions.find(t=>t.id===id)?.neighbors).toContain(r.id)}
  }
  for(const county of baseRegions){
   const towns=townsForCounty(county.id);
   expect(towns.reduce((n,r)=>n+r.initial_defense,0)).toBe(county.initial_defense);
   expect(towns.reduce((n,r)=>n+r.population,0)).toBe(county.population);
  }
 });
 it('maps every township to a nonempty geometry, finite center, and correct parent county outline',()=>{
  const shape=getTownshipShapes();
  expect(shape.towns).toHaveLength(368);expect(shape.counties).toHaveLength(22);
  for(const t of shape.towns){expect(t.path).toMatch(/^M/);expect(t.path).not.toMatch(/NaN|undefined/);expect(t.center.every(Number.isFinite)).toBe(true)}
  expect(new Set(shape.towns.map(t=>t.id))).toEqual(new Set(townshipRegions.map(r=>r.id)));
 });
 it('preserves every faction, integer totals, incumbent, player pools, logs, and check-ins during migration',()=>{
  const game=newMock('county');
  for(const [i,r] of game.regions.entries()){
   const winner=TEAMS[i%4].id;
   r.owner=winner;r.forces={blue:151,green:101,white:71,red:39};
   r.forces[winner]=r.initial_defense+127;r.current_defense=r.forces[winner];
  }
  game.players[0].pool=9321;game.checkinDays={'a':{checkedIn:true,credited:500}};
  const next=expandTownships(game);
  expect(next.regions).toHaveLength(368);
  expect(next.players).toBe(game.players);expect(next.history).toBe(game.history);expect(next.syncHistory).toBe(game.syncHistory);
  expect(next.checkinDays).toBe(game.checkinDays);
  for(const r of game.regions){
   const children=next.regions.filter(t=>t.parent_id===r.id);
   expect(children.every(t=>t.owner===r.owner&&t.current_defense===t.forces[r.owner!])).toBe(true);
   for(const team of TEAMS){const f=children.map(t=>t.forces[team.id]);expect(f.reduce((a,b)=>a+b,0)).toBe(r.forces[team.id]);expect(Math.max(...f)-Math.min(...f)).toBeLessThanOrEqual(1)}
  }
  expect(expandTownships(next)).toBe(next);
 });
 it('keeps neutral ownership and distributes all unsuccessful garrisons without creating territory',()=>{
  const game=newMock('county');game.regions[0].forces.blue=499;
  const expanded=expandTownships(game);
  expect(expanded.regions.every(t=>!t.owner)).toBe(true);
  expect(expanded.regions.reduce((n,t)=>n+t.forces.blue,0)).toBe(499);
 });
});
describe('frontline combat',()=>{
 const setup=()=>{
  const game=newMock(),target=game.regions.find(r=>r.neighbors!.length>=3)!;
  game.players[0].pool=10000;
  const neighbors=target.neighbors!.map(id=>game.regions.find(r=>r.id===id)!);
  const occupy=(r:Region,team:TeamId)=>{r.owner=team;r.forces[team]=1000;r.current_defense=1000};
  return {game,target,neighbors,occupy};
 };
 it('nearby ally reduces cost by ~20%, adds effective garrison, and debits raw pool exactly once',()=>{
  const {game,target,neighbors,occupy}=setup();target.initial_defense=target.current_defense=100;
  occupy(neighbors[0],'blue');occupy(neighbors[1],'red');
  const condition=attackConditions(target,'blue',game.regions);
  expect(condition).toMatchObject({modifier:'support',required:80,allied:1,enemies:1});
  const result=deploy(game,'a',target.id,80);
  expect(result.event).toMatchObject({amount:80,deployedAmount:100,poolAfter:9920,outcome:'capture',tacticalModifier:'support'});
  expect(result.game.regions.find(r=>r.id===target.id)?.forces.blue).toBe(100);
 });
 it('encirclement doubles cost only when every touching region is enemy occupied; mixed opponents qualify',()=>{
  const {game,target,neighbors,occupy}=setup();target.initial_defense=target.current_defense=100;
  for(const [i,r] of neighbors.entries())occupy(r,i%2?'green':'red');
  expect(attackConditions(target,'blue',game.regions)).toMatchObject({modifier:'encircled',required:200});
  expect(()=>deploy(game,'a',target.id,1)).toThrow('投入火力不足');
  const miss=deploy(game,'a',target.id,199);
  expect(miss.event).toMatchObject({deployedAmount:99,outcome:'fail'});
  const win=deploy(miss.game,'a',target.id,2);expect(win.event.outcome).toBe('capture');
  neighbors[0].owner=null;expect(attackConditions(target,'blue',game.regions).modifier).toBe('normal');
 });
 it('requires strict lead over occupied district, retains previous forces and gives no bonus on reinforcement',()=>{
  const {game,target,neighbors,occupy}=setup();occupy(target,'green');occupy(neighbors[0],'blue');
  target.forces.blue=100;target.forces.green=200;target.current_defense=200;
  expect(neededFirepower(target,'blue',game.regions)).toBe(81);
  const miss=deploy(game,'a',target.id,80);expect(miss.event.outcome).toBe('fail');
  const win=deploy(miss.game,'a',target.id,1);expect(win.event).toMatchObject({outcome:'steal',ownerAfter:'blue',teamAfter:201});
  const r=win.game.regions.find(r=>r.id===target.id)!;
  expect(r.forces.green).toBe(200);expect(attackConditions(r,'blue',win.game.regions).modifier).toBe('normal');
  expect(deploy(win.game,'a',r.id,10).event.deployedAmount).toBe(10);
 });
 it('sea-separated islands and county-only mode are not encircled; safe rounding is consistent',()=>{
  const game=newMock(),island=game.regions.find(r=>r.neighbors!.length===0)!;
  expect(attackConditions(island,'blue',game.regions)).toMatchObject({modifier:'normal',allied:0,enemies:0,total:0});
  expect(attackConditions(newMock('county').regions[0],'blue',game.regions).modifier).toBe('normal');
  const c=attackConditions(game.regions[0],'blue',game.regions);
  expect(effectiveDeployment(5,c)).toBe(5);
 });
});
describe('map viewport',()=>{
 it('anchors zoom, clamps bounds to 1–12x, and resets when zoomed out',()=>{
  const zoom=zoomAt(homeView,3,{x:200,y:100});
  expect(zoom).toEqual({scale:3,x:-400,y:-200});expect(zoomAt(zoom,.3,{x:0,y:0})).toEqual(homeView);
  expect(zoomAt(homeView,100,{x:200,y:100}).scale).toBe(12);
  const loc=locateView([300,366]);expect(loc).toEqual({scale:4,x:-900,y:-1098});
 });
});
