import {describe,it,expect} from 'vitest';
import {newMock} from '../src/game/local';
import {mockCheckin,mockCheckinStatus,recordMockActivity,CHECKIN_FP} from '../src/game/checkin';
import {simulateGithub} from '../shared/github.mjs';
import {deploy} from '../shared/rules.mjs';

describe('daily check-in sandbox',()=>{
 it('requires previous Taiwan day activity, rewards exactly once, does not backfill missed days',()=>{
  const day1=new Date('2026-12-18T15:59:59Z'), day2=new Date('2026-12-18T16:00:00Z');
  const a=mockCheckin(newMock(),'a',day1);
  expect(a.status).toMatchObject({date:'2026-12-18',checkedIn:true,credited:0,yesterdayActive:false});
  expect(a.event).toBeNull();
  const b=mockCheckin(a.game,'a',day2);
  expect(b.status).toMatchObject({date:'2026-12-19',checkedIn:true,credited:CHECKIN_FP,yesterdayActive:true,eligible:false});
  expect(b.event).toMatchObject({source:'checkin',credited:CHECKIN_FP,mock:true});
  expect(b.game.players.find(p=>p.id==='a')?.pool).toBe(CHECKIN_FP);
  expect(b.game.players.find(p=>p.id==='a')?.synced).toBe(CHECKIN_FP);
  expect(mockCheckin(b.game,'a',day2).event).toBeNull();
  expect(mockCheckinStatus(b.game,'b',day2).eligible).toBe(false);
  const afterGap=mockCheckin(b.game,'a',new Date('2026-12-20T16:00:00Z'));
  expect(afterGap.status.credited).toBe(0);
  expect(afterGap.game.players.find(p=>p.id==='a')?.pool).toBe(CHECKIN_FP);
 });
 it('recognizes recorded play and keeps sign-in award independent of first GitHub sync',()=>{
  const yesterday=new Date('2026-12-18T02:00:00Z');
  const today=new Date('2026-12-19T02:00:00Z');
  const g=recordMockActivity(newMock(),'b',yesterday);
  expect(mockCheckinStatus(g,'b',today)).toMatchObject({eligible:true,checkedIn:false});
  const r=mockCheckin(g,'b',today);
  const synced=simulateGithub(r.game,'b',5,1);
  expect(synced.event.credited).toBe(1000);
  expect(synced.game.players.find(p=>p.id==='b')?.pool).toBe(1500);
  const attack=deploy(synced.game,'b',synced.game.regions.find(r=>r.parent_id==='chiayi-city')!.id,500);
  expect(attack.event.poolAfter).toBe(1000);
 });
});
