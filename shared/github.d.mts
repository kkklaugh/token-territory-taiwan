import type {Game,SyncEvent} from '../src/game/types';
export const COMMIT_FP:number,PR_FP:number,GITHUB_CAP:number;
export function simulateGithub(game:Game,playerId:string,commits:number,prs:number):{game:Game,event:SyncEvent};

export function sandboxInitialPending(game:Game,playerId:string):boolean;

export function sandboxPriorGithubCredit(game:Game,playerId:string):number;
