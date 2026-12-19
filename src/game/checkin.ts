import {day} from '../../shared/rules.mjs';
import type {CheckinResult,CheckinStatus,Game,SyncEvent} from './types';

export const CHECKIN_FP=500;
export const checkinKey=(playerId:string,date:string)=>JSON.stringify([playerId,date]);

export function mockCheckinStatus(game:Game,playerId:string,now=new Date()):CheckinStatus{
 const date=day(now),previous=day(new Date(now.getTime()-86400000));
 const today=game.checkinDays?.[checkinKey(playerId,date)];
 const yesterday=game.checkinDays?.[checkinKey(playerId,previous)];
 const yesterdayActive=!!yesterday||[...game.history,...game.syncHistory].some(e=>e.playerId===playerId&&day(new Date(e.date))===previous);
 return {date,reward:CHECKIN_FP,yesterdayActive,checkedIn:today?.checkedIn??false,
  eligible:yesterdayActive&&!today?.checkedIn,credited:today?.credited??0};
}
// Sandbox stores the same once-per-day receipt, independent of cloud state.
export function recordMockActivity(game:Game,playerId:string,now=new Date()):Game{
 const key=checkinKey(playerId,day(now));
 if(game.checkinDays?.[key])return game;
 return {...game,checkinDays:{...game.checkinDays,[key]:{checkedIn:false,credited:0}}};
}
export function mockCheckin(game:Game,playerId:string,now=new Date()):CheckinResult{
 const player=game.players.find(p=>p.id===playerId);
 if(!player)throw Error('請先選擇玩家。');
 const status=mockCheckinStatus(game,playerId,now);
 if(status.checkedIn)return {game,status,event:null};
 const award=status.eligible?status.reward:0;
 if(!Number.isSafeInteger(player.pool+award)||!Number.isSafeInteger(player.synced+award))throw Error('火力數值已達上限。');
 const event:SyncEvent|null=award?{id:crypto.randomUUID(),date:now.getTime(),playerId,playerName:player.name,
  delta:award,credited:award,duplicate:0,source:'checkin',mock:true,
  details:[{date:status.date,tool:'每日簽到',model:'基礎補給',added:award}]}:null;
 const next:Game={...game,checkinDays:{...game.checkinDays,[checkinKey(playerId,status.date)]:{checkedIn:true,credited:award}},
  players:game.players.map(p=>p.id===playerId?{...p,pool:p.pool+award,synced:p.synced+award}:p),
  syncHistory:event?[event,...game.syncHistory].slice(0,150):game.syncHistory};
 return {game:next,status:mockCheckinStatus(next,playerId,now),event};
}
