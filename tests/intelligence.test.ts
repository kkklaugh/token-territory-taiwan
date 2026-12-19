import {describe,expect,it} from 'vitest';
import {campaignIntelligence,mapColor,regionIntelligence} from '../src/game/intelligence';
import {baseRegions,newMock} from '../src/game/local';
import {createGame,deploy} from '../shared/rules.mjs';
import {simulateGithub} from '../shared/github.mjs';

describe('campaign intelligence',()=>{
 it('counts reserve and deployed FP across all regions, including hostile garrisons',()=>{
  let game=newMock('county');
  game=simulateGithub(game,'a',100,0).game;
  game=simulateGithub(game,'b',100,0).game;
  game=deploy(game,'a','chiayi-city',1000).game;
  game=deploy(game,'b','chiayi-city',900).game;
  const stats=campaignIntelligence(game,'mock');
  const blue=stats.armies.find(a=>a.id==='blue')!,green=stats.armies.find(a=>a.id==='green')!;
  expect(blue.reserve).toBe(9000);
  expect(blue.deployed).toBe(1000);
  expect(blue.total).toBe(10000);
  expect(blue.deploymentRate).toBe(.1);
  expect(green.deployed).toBe(900);
  expect(green.territories).toBe(0);
  expect(stats.total).toBe(20000);
  expect(stats.contested[0].region.id).toBe('chiayi-city');
  expect(stats.contested[0].gap).toBe(100);
  expect(stats.hot[0].total).toBe(1900);
  expect(blue.population).toBe(game.regions.find(r=>r.id==='chiayi-city')!.population);
  expect(blue.playerCount).toBe(2);
  expect(stats.todaySupply).toBe(20000);
  expect(stats.todayAttacks).toBe(2);
  expect(stats.todayCaptures).toBe(1);
  expect(stats.todaySteals).toBe(0);
 });
 it('reports empty state without division by zero or invented contested counties',()=>{
  const game=createGame(baseRegions);
  const stats=campaignIntelligence(game,'mock');
  expect(stats.total).toBe(0);
  expect(stats.armies.every(a=>a.deploymentRate===0)).toBe(true);
  expect(stats.contested).toEqual([]);
  expect(stats.hot).toEqual([]);
  expect(mapColor(game.regions[0],'heat',stats)).toBe('#26343e');
 });
 it('excludes yesterday using Taiwan dates and marks capped lists as partial',()=>{
  let game=simulateGithub(newMock(),'a',1,0).game;
  const base=game.syncHistory[0];
  const timestamp=Date.parse('2026-12-18T16:05:00Z'); // 12/19 in Taiwan
  const prev=Date.parse('2026-12-18T15:55:00Z');
  game={...game,playerCount:201,syncHistory:Array.from({length:20},(_,i)=>({...base,id:String(i),date:timestamp,credited:100}))};
  let stats=campaignIntelligence(game,'live','2026-12-19');
  expect(stats.partialPlayers).toBe(true);
  expect(stats.partialSync).toBe(true);
  expect(stats.todaySupply).toBe(2000);
  game.syncHistory[19]={...game.syncHistory[19],date:prev};
  stats=campaignIntelligence(game,'live','2026-12-19');
  expect(stats.partialSync).toBe(false);
  expect(stats.todaySupply).toBe(1900);
 });
 it('ranks only occupied areas with opposing garrisons and keeps incumbent on ties',()=>{
  const game=createGame(baseRegions);
  const region=game.regions[0];
  region.owner='green';region.forces={blue:900,green:900,white:0,red:0};
  const info=regionIntelligence(region);
  expect(info.leader.id).toBe('green');expect(info.challenger.id).toBe('blue');expect(info.gap).toBe(0);
  const stats=campaignIntelligence(game,'mock');
  expect(mapColor(region,'conflict',stats)).toBe('#f0b569');
  expect(mapColor(region,'territory',stats)).toBe('#4cd6a9');
  expect(mapColor(region,'heat',stats)).toBe('#5be7bd');
 });
});
