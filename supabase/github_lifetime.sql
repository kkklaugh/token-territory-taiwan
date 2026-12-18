-- v0.5.1: one-time lifetime contribution supply; daily increments after the import.
-- Run only after github_supply.sql. Preserve all players, balances and deployments.
begin;
alter table territory_private.github_accounts
 add column initial_date date,
 add column initial_imported_at timestamptz,
 add column initial_commits bigint,
 add column initial_prs bigint,
 add column initial_gross bigint,
 add column initial_prior_credit bigint,
 add column initial_credited bigint,
 add column initial_today_commits int,
 add column initial_today_prs int,
 add column initial_today_prior_credit bigint;
create or replace function territory_private.github_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); a territory_private.github_accounts;
begin
 select g.* into a from territory_private.github_accounts g join territory_private.players p on p.id=g.player_id where p.auth_user=u;
 if not found then return null; end if;
 return jsonb_build_object('login',a.login,'lastSync',a.last_sync,'initialImported',a.initial_imported_at is not null,
  'initialDate',a.initial_date,'initialCredited',a.initial_credited);
end $$;

-- The trusted edge function sends a historical aggregate BEFORE today plus today's verified count
-- on the first import; later calls send only daily rows. One player lock serializes imports/deploys.
create function territory_private.github_credit_v051(p_user uuid,p_github_id text,p_login text,p_rows jsonb,p_history jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p territory_private.players; a territory_private.github_accounts; r jsonb; b territory_private.github_daily;
 today date:=(clock_timestamp() at time zone 'UTC')::date;
 d date; c int; n int; dc int; dn int; base_c int; base_n int;
 target bigint; addfp bigint; sumfp bigint:=0; gross bigint:=0; prior bigint:=0; initial boolean:=false;
 commits_added bigint:=0; prs_added bigint:=0; duplicates int:=0; details jsonb:='[]'; event jsonb; eid uuid:=gen_random_uuid();
begin
 if p_user is null or p_github_id is null or p_github_id !~ '^[0-9]{1,20}$' or p_login is null or length(p_login) not between 1 and 100 or
  p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'GitHub 統計格式錯誤。' using errcode='22023'; end if;
 if jsonb_array_length(p_rows) not between 1 and 7 then raise exception '只接受最近七天貢獻。' using errcode='22023'; end if;
 select * into p from territory_private.players where auth_user=p_user for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 select * into a from territory_private.github_accounts where player_id=p.id for update;
 if found and a.github_id<>p_github_id then raise exception '此玩家已綁定另一 GitHub 帳號。' using errcode='22023'; end if;
 begin
  insert into territory_private.github_accounts(player_id,github_id,login) values(p.id,p_github_id,p_login)
    on conflict(player_id) do update set login=excluded.login;
 exception when unique_violation then raise exception '此 GitHub 帳號已綁定其他玩家。' using errcode='22023'; end;
 if a.last_sync is not null and a.last_sync>clock_timestamp()-interval '30 seconds' then raise exception '請等待 30 秒再同步。' using errcode='22023'; end if;
 initial:=a.initial_imported_at is null;
 if initial then
  if p_history is null or jsonb_typeof(p_history)<>'object' or
   coalesce(p_history->>'date','')<>today::text or
   coalesce(jsonb_typeof(p_history->'commits'),'')<>'number' or coalesce(p_history->>'commits','') !~ '^[0-9]{1,10}$' or
   coalesce(jsonb_typeof(p_history->'prs'),'')<>'number' or coalesce(p_history->>'prs','') !~ '^[0-9]{1,10}$' or
   jsonb_array_length(p_rows)<>1 then raise exception '首次須同步完整歷史與今日貢獻，請重新同步。' using errcode='22023'; end if;
  commits_added:=(p_history->>'commits')::bigint;
  prs_added:=(p_history->>'prs')::bigint;
 else
  if p_history is not null and jsonb_typeof(p_history)<>'null' then raise exception '歷史補給已領取，請重新同步每日貢獻。' using errcode='22023'; end if;
 end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r)<>'object' or coalesce(r->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or
   coalesce(jsonb_typeof(r->'commits'),'')<>'number' or coalesce(r->>'commits','') !~ '^[0-9]{1,7}$' or
   coalesce(jsonb_typeof(r->'prs'),'')<>'number' or coalesce(r->>'prs','') !~ '^[0-9]{1,7}$' then raise exception 'GitHub 統計格式錯誤。' using errcode='22023'; end if;
  d:=(r->>'date')::date; c:=(r->>'commits')::int; n:=(r->>'prs')::int;
  if d<today-6 or d>today or c>1000000 or n>1000000 then raise exception '日期或貢獻數量超出範圍。' using errcode='22023'; end if;
  if initial and d<>today then raise exception '首次統計日期已變更，請重新同步。' using errcode='22023'; end if;
  if not initial and d<a.initial_date then continue; end if; -- historical dates are closed permanently
  select * into b from territory_private.github_daily where github_id=p_github_id and usage_date=d for update;
  if initial then
   -- Full historical grant at existing conversion rates. Subtract ALL prior v0.5 credit (spent or unspent).
   select coalesce(sum(credited),0) into prior from territory_private.github_daily where github_id=p_github_id;
   commits_added:=commits_added+c; prs_added:=prs_added+n;
   gross:=100*commits_added+500*prs_added;
   sumfp:=greatest(0,gross-prior);
   base_c:=greatest(c,coalesce(b.commits,0)); base_n:=greatest(n,coalesce(b.prs,0));
   -- Keep today's legacy award in the account audit, then open a new daily ledger above this baseline.
   update territory_private.github_accounts set initial_date=d,initial_imported_at=clock_timestamp(),
    initial_commits=commits_added,initial_prs=prs_added,initial_gross=gross,initial_prior_credit=prior,
    initial_credited=sumfp,initial_today_commits=base_c,initial_today_prs=base_n,initial_today_prior_credit=coalesce(b.credited,0)
    where player_id=p.id;
   insert into territory_private.github_daily(github_id,usage_date,commits,prs,credited) values(p_github_id,d,base_c,base_n,0)
    on conflict(github_id,usage_date) do update set commits=excluded.commits,prs=excluded.prs,credited=0;
   details:=jsonb_build_array(jsonb_build_object('date',d,'tool','GitHub 首次歷史補給','model',commits_added||' commits / '||prs_added||' PR','added',sumfp,'commits',commits_added,'prs',prs_added));
  else
   base_c:=case when d=a.initial_date then a.initial_today_commits else 0 end;
   base_n:=case when d=a.initial_date then a.initial_today_prs else 0 end;
   dc:=greatest(0,c-greatest(base_c,coalesce(b.commits,0))); dn:=greatest(0,n-greatest(base_n,coalesce(b.prs,0)));
   c:=greatest(c,base_c,coalesce(b.commits,0)); n:=greatest(n,base_n,coalesce(b.prs,0));
   target:=least(10000,100::bigint*(c-base_c)+500::bigint*(n-base_n));
   addfp:=greatest(0,target-coalesce(b.credited,0));
   insert into territory_private.github_daily(github_id,usage_date,commits,prs,credited) values(p_github_id,d,c,n,target)
    on conflict(github_id,usage_date) do update set commits=excluded.commits,prs=excluded.prs,credited=excluded.credited;
   sumfp:=sumfp+addfp; commits_added:=commits_added+dc; prs_added:=prs_added+dn;
   if dc+dn=0 then duplicates:=duplicates+1; end if;
   if dc+dn>0 then details:=details||jsonb_build_array(jsonb_build_object('date',d,'tool','GitHub 每日補給','model',dc||' commits / '||dn||' PR','added',addfp,'commits',dc,'prs',dn)); end if;
  end if;
 end loop;
 update territory_private.github_accounts set last_sync=clock_timestamp() where player_id=p.id returning * into a;
 event:=jsonb_build_object('id',eid,'date',floor(extract(epoch from clock_timestamp())*1000)::bigint,
  'playerId',p.id,'playerName',p.name,'delta',sumfp,'credited',sumfp,'duplicate',duplicates,'details',details,
  'commits',commits_added,'prs',prs_added,'source','github','mock',false,'initial',initial,'gross',gross,'priorCredit',prior);
 if sumfp>0 or initial then
  update territory_private.players set pool=pool+sumfp,synced=synced+sumfp where id=p.id;
  insert into territory_private.sync_events(id,player_id,event) values(eid,p.id,event);
  perform territory_private.bump();
 end if;
 return jsonb_build_object('event',event,'pool',p.pool+sumfp,'login',p_login,'lastSync',a.last_sync,
  'initialImported',true,'initialDate',a.initial_date,'initialCredited',a.initial_credited);
end $$;
revoke execute on function territory_private.github_credit_v051(uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function territory_private.github_credit_v051(uuid,text,text,jsonb,jsonb) to service_role;
create function public.tt_github_credit_v051(p_user uuid,p_github_id text,p_login text,p_rows jsonb,p_history jsonb)
returns jsonb language sql security invoker set search_path='' as $$ select territory_private.github_credit_v051(p_user,p_github_id,p_login,p_rows,p_history); $$;
revoke execute on function public.tt_github_credit_v051(uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.tt_github_credit_v051(uuid,text,text,jsonb,jsonb) to service_role;
-- Prevent any stale Edge Function/client from granting the old 7-day reward after lifetime import.
revoke execute on function public.tt_github_credit(uuid,text,text,jsonb),territory_private.github_credit(uuid,text,text,jsonb) from public,anon,authenticated,service_role;
commit;
