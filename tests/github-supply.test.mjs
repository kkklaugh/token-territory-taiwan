import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import {getContributionRows,getInitialViewer,getHistoricalContributions,historicalIntervals,matchIdentity,utcDays} from '../supabase/functions/github-sync/github.ts';
import {simulateGithub} from '../shared/github.mjs';
import {createGame} from '../shared/rules.mjs';
let db;
const u1='00000000-0000-4000-8000-000000000001',u2='00000000-0000-4000-8000-000000000002';
const query=async(sql,params=[]) => (await db.query(sql,params)).rows;
async function user(u,provider='github'){await db.exec('reset role');await query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[u,JSON.stringify({app_metadata:{provider}})]);await db.exec('set role authenticated')}
const rpc=async(sql,params=[]) => (await query(sql,params))[0].result;
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
 grant usage on schema auth to anon,authenticated;
 grant execute on function auth.uid(),auth.jwt() to anon,authenticated;
 insert into auth.users values ('${u1}'),('${u2}');`);
 for(const file of ['schema.sql','profile_sync.sql','profile_mvp_no_bio.sql','github_supply.sql'])await db.exec(fs.readFileSync(new URL('../supabase/'+file,import.meta.url),'utf8'));
},30000);
afterAll(async()=>{await db?.close()});
it('only trusted server credits GitHub; unique account, dedupe, lower counts, cap and old routes blocked',async()=>{
 await user(u1);let state=await rpc('select public.tt_state() result');expect(state.game.players[0].pool).toBe(0);
 await expect(query('select public.tt_issue_token()')).rejects.toThrow();
 await expect(query("select public.tt_profile_request('some-user',current_date)")).rejects.toThrow();
 const day=(await query("select (now() at time zone 'UTC')::date::text d"))[0].d;
 async function credit(c,p,userid=u1,id='123'){
  await db.exec('reset role');await db.exec("update territory_private.github_accounts set last_sync=now()-interval '1 minute'; set role service_role");
  return rpc('select public.tt_github_credit($1,$2,$3,$4::jsonb) result',[userid,id,'tester',JSON.stringify([{date:day,commits:c,prs:p}])]);
 }
 await expect(query("select public.tt_github_credit($1,'123','test','[]')",[u1])).rejects.toThrow();
 expect((await credit(5,2)).event.credited).toBe(1500);
 expect((await credit(5,2)).event.credited).toBe(0);
 expect((await credit(6,3)).event.credited).toBe(600);
 expect((await credit(1,1)).event.credited).toBe(0);
 expect((await credit(1000,3)).event.credited).toBe(7900);
 expect((await credit(1001,4)).event.credited).toBe(0);
 await user(u2,'google');await rpc('select public.tt_state() result');expect(await rpc('select public.tt_github_status() result')).toBeNull();
 await expect(credit(10,1,u2)).rejects.toThrow('其他玩家');
 await expect(credit(10,1,u1,'124')).rejects.toThrow('另一 GitHub');
 await user(u1);state=await rpc('select public.tt_state() result');expect(state.game.players.find(p=>p.id===state.me).pool).toBe(10000);
 expect(await rpc('select public.tt_github_status() result')).toMatchObject({login:'tester'});
 expect(JSON.stringify(state.game)).not.toContain('tester');
 const attack=await rpc("select public.tt_deploy('chiayi-city',500,gen_random_uuid()) result");expect(attack.event.outcome).toBe('capture');
 expect(attack.event.poolAfter).toBe(9500);
 await db.exec('reset role; set role anon');await expect(query("select public.tt_github_credit($1,'123','test','[]')",[u1])).rejects.toThrow();
},30000);
it('lifetime one-time catch-up subtracts prior spent credit, closes old dates, caps new increments, and rejects duplicate claims',async()=>{
 await db.exec('reset role');
 await db.exec(fs.readFileSync(new URL('../supabase/github_lifetime.sql',import.meta.url),'utf8'));
 const day=(await query("select (now() at time zone 'UTC')::date::text d"))[0].d;
 const yesterday=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 async function credit(rows,history=null,uid=u1,id='123'){
  await db.exec('reset role');await db.exec("update territory_private.github_accounts set last_sync=now()-interval '1 minute'; set role service_role");
  return rpc("select public.tt_github_credit_v051($1,$2,'tester',$3::jsonb,$4::jsonb) result",[uid,id,JSON.stringify(rows),history===null?null:JSON.stringify(history)]);
 }
 const before=(await query("select pool,synced from territory_private.players where auth_user=$1",[u1]))[0];
 const historical={date:day,commits:200,prs:30},today={date:day,commits:1100,prs:4};
 const first=await credit([today],historical);
 expect(first.event).toMatchObject({initial:true,commits:1300,prs:34,gross:147000,priorCredit:10000,credited:137000});
 expect(Number(first.pool)).toBe(Number(before.pool)+137000);
 await expect(credit([today],historical)).rejects.toThrow('已領取');
 expect((await credit([{...today,commits:1101,prs:5},{date:yesterday,commits:999,prs:99}])).event.credited).toBe(600);
 expect((await credit([{...today,commits:1101,prs:5}])).event.credited).toBe(0);
 expect((await credit([{...today,commits:1090,prs:2}])).event.credited).toBe(0);
 expect((await credit([{...today,commits:1200,prs:5}])).event.credited).toBe(9400);
 expect((await credit([{...today,commits:1500,prs:9}])).event.credited).toBe(0);
 const zero=await credit([{date:day,commits:0,prs:0}],{date:day,commits:0,prs:0},u2,'456');
 expect(zero.event).toMatchObject({initial:true,credited:0}); expect(zero.initialImported).toBe(true);
 expect((await credit([{date:day,commits:1,prs:1}],null,u2,'456')).event.credited).toBe(600);
 await user(u1);expect(await rpc('select public.tt_github_status() result')).toMatchObject({login:'tester',initialImported:true,initialCredited:137000});
 await expect(query("select public.tt_github_credit_v051($1,'123','test','[]',null)",[u1])).rejects.toThrow();
 await db.exec('reset role; set role service_role');await expect(query("select public.tt_github_credit($1,'123','test','[]')",[u1])).rejects.toThrow();
},30000);
it('initial GitHub query reads all non-overlapping historical intervals, including leap years and today, atomically',async()=>{
 const now=new Date('2026-12-19T02:00:00Z'),day='2026-12-19';
 const first=await getInitialViewer('test',now,async()=>new Response(JSON.stringify({data:{viewer:{databaseId:123,login:'tester',createdAt:'2020-03-01T00:00:00Z',today:{contributionYears:[2026,2019],totalCommitContributions:10,totalPullRequestContributions:2}}}})));
 expect(first.firstYear).toBe(2019);expect(first.row).toEqual({date:day,commits:10,prs:2});
 const intervals=historicalIntervals(first.firstYear,day);
 expect(intervals[0].start).toBe('2019-01-01T00:00:00.000Z');
 expect(Date.parse(intervals.at(-1).end)+1).toBe(Date.parse(day+'T00:00:00Z'));
 for(let i=1;i<intervals.length;i++)expect(Date.parse(intervals[i].start)).toBe(Date.parse(intervals[i-1].end)+1);
 const history=await getHistoricalContributions('test',first,async(url,opts)=>{
  const ids=[...opts.body.matchAll(/h(\d+): contributionsCollection/g)].map(m=>m[1]);
  return new Response(JSON.stringify({data:{viewer:{databaseId:123,login:'tester',...Object.fromEntries(ids.map(i=>['h'+i,{totalCommitContributions:100,totalPullRequestContributions:3}]))}}}));
 });
 expect(history).toEqual({date:day,commits:100*intervals.length,prs:3*intervals.length});
 await expect(getHistoricalContributions('test',first,async()=>new Response(JSON.stringify({errors:[{}]})))).rejects.toThrow();
});
it('GitHub query requests counts only, rejects missing fields, checks OAuth account identity',async()=>{
 const now=new Date('2026-12-19T02:00:00Z');expect(utcDays(now)[0]).toBe('2026-12-13');
 const viewer={databaseId:123,login:'tester',...Object.fromEntries(Array.from({length:7},(_,i)=>['d'+i,{totalCommitContributions:i,totalPullRequestContributions:1}]))};
 const result=await getContributionRows('test',now,async(url,opts)=>{expect(url).toBe('https://api.github.com/graphql');expect(opts.body).toContain('totalCommitContributions');expect(opts.body).not.toContain('repositories');return new Response(JSON.stringify({data:{viewer}}))});
 expect(result.rows.at(-1)).toEqual({date:'2026-12-19',commits:6,prs:1});
 expect(matchIdentity([{provider:'github',id:'123'}],result.githubId)).toBe(true);
 expect(matchIdentity([{provider:'google',id:'123'}],result.githubId)).toBe(false);
 await expect(getContributionRows('test',now,async()=>new Response(JSON.stringify({data:{viewer:{}},errors:[{}]})))).rejects.toThrow();
});
it('sandbox supply independent of live, capped and converted',()=>{
 const game=createGame([],[{id:'a',name:'test',team:'blue'}]);const r=simulateGithub(game,'a',3,1);expect(r.event.credited).toBe(800);
 expect(r.event.initial).toBe(true);expect(simulateGithub(r.game,'a',1000,0).event.credited).toBe(10000);
 expect(simulateGithub(game,'a',1000,0).event.credited).toBe(100000);
});
