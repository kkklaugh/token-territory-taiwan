import initial from '../data/counties.json';
import {expandTownships,townshipRegions} from './townships';
import type {Game,Region} from './types';
import {createGame,migrateGame} from '../../shared/rules.mjs';
export const MOCK_KEY='token-territory-github-sandbox-v1';
export const baseRegions=initial as Omit<Region,'forces'>[];
export const newMock=(level:'county'|'township'='township')=>createGame(level==='county'?baseRegions:townshipRegions,[{id:'a',name:'青鋒 Agent',team:'blue'},{id:'b',name:'翠羽 Agent',team:'green'},{id:'c',name:'星河 Agent',team:'white'},{id:'d',name:'蒼穹 Agent',team:'blue'},{id:'e',name:'赤焰 Agent',team:'red'}]);
export function loadMock():Game{try{const raw=localStorage.getItem(MOCK_KEY);if(!raw)return newMock();const g=JSON.parse(raw) as Game;if(![1,2,3].includes(g.version)||![22,368].includes(g.regions.length)||!g.baselines||!g.daily)return newMock();const migrated=migrateGame(g);if(!migrated.players.some(p=>p.id==='d'))migrated.players.push({id:'d',name:'蒼穹 Agent',team:'blue',color:'#4d9cff',pool:0,synced:0});if(!migrated.players.some(p=>p.id==='e'))migrated.players.push({id:'e',name:'赤焰 Agent',team:'red',color:'#f48383',pool:0,synced:0});return expandTownships(migrated);}catch{return newMock();}}
export function saveMock(g:Game){try{localStorage.setItem(MOCK_KEY,JSON.stringify(g));}catch{/* storage disabled */}}
