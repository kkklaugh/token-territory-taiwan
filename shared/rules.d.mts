import type {Game,Player,Region,Battle,SyncEvent,UsageRow,Team,TeamId,Forces} from '../src/game/types';
export const DAILY_CAP:number;
export const TOKEN_MULTIPLIER:number;
export function day(date?:Date):string;
export const TEAMS:Team[];
export function randomTeam():TeamId;
export function teamInfo(id:TeamId|null|undefined):Team|undefined;
export function emptyForces():Forces;
export function makePlayer<T extends {team?:TeamId;color?:string}>(p:T):T&{team:TeamId;color:string};
export function createGame(regions:(Omit<Region,'forces'> & {forces?:Forces})[],players?:Array<{id:string;name:string;color?:string;team?:TeamId}>):Game;
export function migrateGame(game:Game):Game;
export interface AttackConditions{base:number;required:number;modifier:'support'|'encircled'|'normal';numerator:number;denominator:number;allied:number;enemies:number;neutral:number;total:number}
export function attackConditions(region:Region,team?:TeamId|null,regions?:Region[]):AttackConditions;
export function effectiveDeployment(amount:number,conditions:AttackConditions):number;
export function neededFirepower(region:Region,team?:TeamId|null,regions?:Region[]):number;
export function normalizeRows(raw:unknown,today?:string):UsageRow[];
export function syncUsage(game:Game,playerId:string,raw:unknown,options?:{mock?:boolean;today?:string;cap?:number;multiplier?:number}):{game:Game;event:SyncEvent};
export function deploy(game:Game,playerId:string,regionId:string,amount:number):{game:Game;event:Battle};
export function publicGame(game:Game):Game;
