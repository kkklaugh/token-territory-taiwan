import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import {createGame,syncUsage,deploy,day,TEAMS,migrateGame} from '../shared/rules.mjs';
const regions=JSON.parse(fs.readFileSync(new URL('../src/data/counties.json',import.meta.url)));
const players=[{id:'a',name:'A',team:'blue'},{id:'b',name:'B',team:'green'}];
const make=(n,device='device-123',date=day())=>({date,device_id:device,tool:'codex',model:'gpt-test',input_tokens:n-1,output_tokens:1,total_tokens:n});
function initial(){return createGame(regions,players)}
describe('game rules',()=>{
 it('22 regions and 2025 population total',()=>{expect(regions.length).toBe(22);expect(regions.reduce((n,r)=>n+r.population,0)).toBe(23299132);expect(regions.every(r=>r.initial_defense===Math.max(500,Math.ceil(r.population/1000))&&r.parent_id===null)).toBe(true)});
 it('credits only the increased cumulative amount, stale snapshots do not reduce baseline',()=>{let g=initial();for(const n of [1000,1000,700,1200])g=syncUsage(g,'a',[make(n)]).game;expect(g.players[0].pool).toBe(1200);expect(g.syncHistory.map(e=>e.delta)).toEqual([200,0,0,1000])});
 it('separate devices add, across devices daily cap applies atomically',()=>{let g=syncUsage(initial(),'a',[make(100000)]).game;expect(()=>syncUsage(g,'a',[make(200000,'other-device')])).toThrow('超過');expect(g.players[0].pool).toBe(100000)});
 it('rejects invalid data or mock stats in real mode',()=>{expect(()=>syncUsage(initial(),'a',[{...make(100),prompt:'secret'}])).toThrow();expect(()=>syncUsage(initial(),'a',[{...make(100),total_tokens:101}])).toThrow();expect(()=>syncUsage(initial(),'a',[{...make(100),tool:'mock'}])).toThrow()});
 it('equal neutral capture, equal enemy fail, > steal, friendly reinforce, failed deployment charged',()=>{let g=syncUsage(initial(),'a',[make(6000)]).game;g=syncUsage(g,'b',[make(6000)]).game;let r=deploy(g,'a','chiayi-city',500);expect(r.event.outcome).toBe('capture');r=deploy(r.game,'b','chiayi-city',500);expect(r.event.outcome).toBe('fail');expect(r.game.players[1].pool).toBe(5500);r=deploy(r.game,'b','chiayi-city',501);expect(r.event.outcome).toBe('steal');r=deploy(r.game,'b','chiayi-city',499);expect(r.event.outcome).toBe('reinforce');expect(r.game.regions.find(x=>x.id==='chiayi-city').current_defense).toBe(1500);expect(()=>deploy(r.game,'b','chiayi-city',999999)).toThrow();});
});

it('four teams: allied players combine, unsuccessful deployments stay and a tie preserves incumbent',()=>{
 const members=[{id:'a',name:'A',team:'blue'},{id:'aa',name:'AA',team:'blue'},{id:'b',name:'B',team:'green'},{id:'c',name:'C',team:'white'},{id:'d',name:'D',team:'red'}];
 let g=createGame(regions,members);
 for(const p of members)g=syncUsage(g,p.id,[make(5000)]).game;
 const doIt=(p,n)=>{const r=deploy(g,p,'chiayi-city',n);g=r.game;return r.event};
 expect(doIt('a',200).outcome).toBe('fail');
 expect(doIt('aa',300).outcome).toBe('capture');
 expect(doIt('b',500).outcome).toBe('fail');
 expect(doIt('c',400).outcome).toBe('fail');
 expect(doIt('d',501).outcome).toBe('steal');
 expect(doIt('aa',1).outcome).toBe('fail');
 expect(doIt('a',1).outcome).toBe('steal');
 const r=g.regions.find(x=>x.id==='chiayi-city');
 expect(r.owner).toBe('blue');expect(r.forces).toEqual({blue:502,green:500,white:400,red:501});
 expect(r.current_defense).toBe(502);
 expect(TEAMS.map(t=>t.id)).toEqual(['blue','green','white','red']);
 expect(g.players.find(p=>p.id==='a').pool).toBe(4799);
});
it('v1 player ownership migrates to the team and preserves current garrisons and pools',()=>{
 const v1={...initial(),version:1,regions:regions.map(r=>({...r,owner:r.id==='chiayi-city'?'a':null,current_defense:r.id==='chiayi-city'?1234:r.initial_defense}))};
 v1.players[0].pool=333;
 const migrated=migrateGame(v1);
 expect(migrated.version).toBe(3);
 expect(migrated.regions.find(r=>r.id==='chiayi-city')).toMatchObject({owner:'blue',forces:{blue:1234,green:0,white:0,red:0}});
 expect(migrated.players[0].pool).toBe(333);
});
