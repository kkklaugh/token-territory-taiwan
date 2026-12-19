import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
let db,today,yesterday;
const u1='00000000-0000-4000-8000-000000000101',u2='00000000-0000-4000-8000-000000000102',u3='00000000-0000-4000-8000-000000000103',u4='00000000-0000-4000-8000-000000000104';
const query=async(sql,params=[]) => (await db.query(sql,params)).rows;
const rpc=async(sql,params=[]) => (await query(sql,params))[0].result;
async function user(u,provider='github'){
 await db.exec('reset role');await query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[u,JSON.stringify({app_metadata:{provider}})]);await db.exec('set role authenticated');
}
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
 grant usage on schema auth to anon,authenticated;
 grant execute on function auth.uid(),auth.jwt() to anon,authenticated;
 insert into auth.users values ('${u1}'),('${u2}'),('${u3}'),('${u4}');`);
 for(const file of ['schema.sql','profile_sync.sql','profile_mvp_no_bio.sql','github_supply.sql','github_lifetime.sql','daily_checkin.sql'])
  await db.exec(fs.readFileSync(new URL('../supabase/'+file,import.meta.url),'utf8'));
 const d=(await query("select (clock_timestamp() at time zone 'Asia/Taipei')::date::text today,((clock_timestamp() at time zone 'Asia/Taipei')::date-1)::text yesterday"))[0];today=d.today;yesterday=d.yesterday;
},30000);
afterAll(async()=>await db?.close());
it('registers without credit on first day, awards 500 once on next day, serializes repeated requests and integrates deployment',async()=>{
 await user(u1);const s=await rpc('select public.tt_state() result');
 expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({date:today,eligible:false,checkedIn:false,reward:500});
 let r=await rpc('select public.tt_checkin() result');expect(r.status).toMatchObject({checkedIn:true,credited:0});expect(r.event).toBeNull();
 expect((await rpc('select public.tt_checkin() result')).event).toBeNull();
 // Advance the recorded date only inside the isolated test database.
 await db.exec('reset role');await query("update territory_private.checkin_days set activity_date=$1::date,checked_in_at=$1::date::timestamp at time zone 'Asia/Taipei' where player_id=$2",[yesterday,s.me]);
 await user(u1);
 expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({eligible:true,checkedIn:false,yesterdayActive:true});
 const claims=await Promise.all([rpc('select public.tt_checkin() result'),rpc('select public.tt_checkin() result')]);
 expect(claims.map(c=>c.event?.credited??0).sort((a,b)=>a-b)).toEqual([0,500]);
 expect(claims[0].status).toMatchObject({checkedIn:true,eligible:false,credited:500});
 expect(claims[1].game.players.find(p=>p.id===s.me)).toMatchObject({pool:500,synced:500});
 expect(claims[1].game.syncHistory.filter(e=>e.source==='checkin')).toHaveLength(1);
 const a=await rpc("select public.tt_deploy('chiayi-city',500,gen_random_uuid()) result");
 expect(a.event.poolAfter).toBe(0);expect(a.event.outcome).toBe('capture');
 expect((await rpc('select public.tt_checkin() result')).event).toBeNull();
 // A subsequent initial GitHub import is not reduced by the independent sign-in reward.
 await db.exec('reset role; set role service_role');const utc=(await query("select (now() at time zone 'UTC')::date::text d"))[0].d;
 r=await rpc("select public.tt_github_credit_v051($1,'123','tester',$2::jsonb,$3::jsonb) result",[u1,JSON.stringify([{date:utc,commits:5,prs:1}]),JSON.stringify({date:utc,commits:0,prs:0})]);
 expect(r.event).toMatchObject({credited:1000,priorCredit:0});
 expect(r.pool).toBe(1000);
},30000);

it('recognizes zero-credit verified sync even after another sync, scopes all reads and writes to the authenticated player',async()=>{
 await user(u2,'google');const s=await rpc('select public.tt_state() result');
 expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({eligible:false,checkedIn:false});
 await expect(query("select territory_private.checkin_view($1::uuid,current_date)",[s.me])).rejects.toThrow();
 await expect(query("insert into territory_private.checkin_days(player_id,activity_date,credited) values($1,current_date,500)",[s.me])).rejects.toThrow();
 await expect(query('select public.tt_checkin(500)')).rejects.toThrow();
 await db.exec('reset role; set role service_role');
 const utc=(await query("select (now() at time zone 'UTC')::date::text d"))[0].d;
 const zero=await rpc("select public.tt_github_credit_v051($1,'456','zero',$2::jsonb,$3::jsonb) result",[u2,JSON.stringify([{date:utc,commits:0,prs:0}]),JSON.stringify({date:utc,commits:0,prs:0})]);
 expect(zero.event.credited).toBe(0);
 // Simulate yesterday's successful sync, then today's zero-increment sync.
 await db.exec('reset role');await query("update territory_private.github_accounts set last_sync=$1::date::timestamp at time zone 'Asia/Taipei' where player_id=$2",[yesterday,s.me]);
 await db.exec('set role service_role');
 expect((await rpc("select public.tt_github_credit_v051($1,'456','zero',$2::jsonb,null) result",[u2,JSON.stringify([{date:utc,commits:0,prs:0}])])).event.credited).toBe(0);
 await user(u2,'google');expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({eligible:true,checkedIn:false});
 expect((await rpc('select public.tt_checkin() result')).event.credited).toBe(500);
 await db.exec('reset role; set role anon');await expect(query('select public.tt_checkin()')).rejects.toThrow();await expect(query('select public.tt_checkin_status()')).rejects.toThrow();
 await user(u2,'email');await expect(query('select public.tt_checkin()')).rejects.toThrow();
},30000);

it('uses server timestamps from registration and battles as prior-day activity, but not earlier days',async()=>{
 await user(u3,'google');const a=await rpc('select public.tt_state() result');
 await db.exec('reset role');
 await query("update territory_private.players set created_at=$1::date::timestamp at time zone 'Asia/Taipei' where id=$2",[yesterday,a.me]);
 await user(u3,'google');expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({eligible:true,yesterdayActive:true});
 await user(u4);const b=await rpc('select public.tt_state() result');
 await db.exec('reset role');await query("update territory_private.players set pool=600,created_at=($1::date-1)::timestamp at time zone 'Asia/Taipei' where id=$2",[yesterday,b.me]);
 await user(u4);expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({eligible:false});
 await rpc("select public.tt_deploy('chiayi-city',100,gen_random_uuid()) result");
 await db.exec('reset role');await query("update territory_private.battles set created_at=$1::date::timestamp at time zone 'Asia/Taipei' where player_id=$2",[yesterday,b.me]);
 await user(u4);expect(await rpc('select public.tt_checkin_status() result')).toMatchObject({eligible:true,yesterdayActive:true});
},30000);
