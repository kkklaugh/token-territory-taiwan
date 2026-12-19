export type TeamId='blue'|'green'|'white'|'red';
export type Forces=Record<TeamId,number>;
export interface Team{id:TeamId;name:string;color:string}
export interface Region{id:string;name:string;level:'county'|'township';parent_id:string|null;population:number;initial_defense:number;owner:TeamId|null;current_defense:number;forces:Forces;neighbors?:string[];population_estimated?:boolean;parent_name?:string}
export interface Player{id:string;name:string;color:string;team:TeamId;pool:number;synced:number}
export interface UsageRow{date:string;tool:string;model:string;device_id?:string;session_hash?:string;input_tokens:number;output_tokens:number;total_tokens:number}
export type Outcome='capture'|'steal'|'fail'|'reinforce';
export interface Battle{id:string;date:number;regionId:string;regionName:string;playerId:string;playerName:string;team:TeamId;previousOwner:TeamId|null;outcome:Outcome;amount:number;threshold:number;defenseBefore:number;defenseAfter:number;poolAfter:number;gap:number;teamBefore?:number;teamAfter?:number;ownerAfter?:TeamId|null;forces?:Forces;legacy?:boolean;deployedAmount?:number;tacticalModifier?:'support'|'encircled'|'normal'}
export interface SyncEvent{id:string;date:number;playerId:string;playerName:string;delta:number;credited:number;duplicate:number;details:{date:string;tool:string;model:string;added:number;commits?:number;prs?:number}[];mock:boolean;source?:string;commits?:number;prs?:number;initial?:boolean;gross?:number;priorCredit?:number}
export interface Game{version:number;revision?:number;playerCount?:number;regions:Region[];players:Player[];history:Battle[];syncHistory:SyncEvent[];baselines?:Record<string,number>;daily?:Record<string,number>;checkinDays?:Record<string,{checkedIn:boolean;credited:number}>}

export interface ProfileClaim{handle:string;url:string;proof:string;verified:boolean;pending:boolean;baseline:number|null;baselineDate:string|null;usageDate:string;requestedAt:string|null;reviewedAt:string|null;lastCredited:number}

export interface GitHubStatus{login:string;lastSync:string|null;initialImported?:boolean;initialDate?:string|null;initialCredited?:number|null}
export interface GitHubResult extends GitHubStatus{event:SyncEvent;pool:number;lastSync:string;rows:{date:string;commits:number;prs:number}[]}

export interface CheckinStatus{date:string;reward:number;yesterdayActive:boolean;checkedIn:boolean;eligible:boolean;credited:number}
export interface CheckinResult{status:CheckinStatus;game:Game;event:SyncEvent|null}
