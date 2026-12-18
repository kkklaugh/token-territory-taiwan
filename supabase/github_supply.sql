-- v0.5: GitHub verified contribution supply. Non-destructive; legacy data retained.
begin;
create or replace function territory_private.require_google() returns uuid
language plpgsql stable security invoker set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or coalesce(auth.jwt()->'app_metadata'->>'provider','') not in ('google','github') then
  raise exception '請使用 GitHub 或 Google 帳號登入。' using errcode='28000';
 end if;
 return u;
end $$;
drop policy tt_revision_read on public.tt_revision;
create policy tt_revision_read on public.tt_revision for select to authenticated using (
 (select auth.uid()) is not null and (select auth.jwt()->'app_metadata'->>'provider') in ('google','github')
);
-- Cut off all unverified legacy supply endpoints. Existing balances, deployments and history remain.
revoke execute on function public.tt_issue_token(),public.tt_sync(text,jsonb),public.tt_profile_request(text,date),public.tt_profile_cancel(),public.tt_profile_state() from public,anon,authenticated;
revoke execute on function territory_private.issue_token(),territory_private.sync_usage(text,jsonb) from public,anon,authenticated;
revoke execute on function territory_private.profile_request(text,date),territory_private.profile_cancel(),territory_private.profile_state() from public,anon,authenticated;
delete from territory_private.sync_tokens;
update territory_private.profile_claims set requested_at=null where requested_at is not null;

create table territory_private.github_accounts(
 player_id uuid primary key references territory_private.players(id) on delete cascade,
 github_id text not null unique check(github_id ~ '^[0-9]{1,20}$'),
 login text not null check(length(login) between 1 and 100),
 last_sync timestamptz
);
create table territory_private.github_daily(
 github_id text not null references territory_private.github_accounts(github_id) on delete cascade,
 usage_date date not null, commits integer not null check(commits between 0 and 1000000),
 prs integer not null check(prs between 0 and 1000000),
 credited bigint not null check(credited between 0 and 10000),
 primary key(github_id,usage_date)
);
alter table territory_private.github_accounts enable row level security;
alter table territory_private.github_daily enable row level security;
revoke all on territory_private.github_accounts,territory_private.github_daily from public,anon,authenticated;

create function territory_private.github_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); a territory_private.github_accounts;
begin
 select g.* into a from territory_private.github_accounts g join territory_private.players p on p.id=g.player_id where p.auth_user=u;
 if not found then return null; end if;
 return jsonb_build_object('login',a.login,'lastSync',a.last_sync);
end $$;

-- Only the server-side Edge Function can invoke this trusted credit writer.
-- Accepts counts fetched server-side. Client cannot specify counts or player ID to the Edge Function.
create function territory_private.github_credit(p_user uuid,p_github_id text,p_login text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p territory_private.players; a territory_private.github_accounts; r jsonb; b territory_private.github_daily;
 today date:=(clock_timestamp() at time zone 'UTC')::date;
 d date; c int; n int; dc int; dn int; target bigint; addfp bigint; sumfp bigint:=0;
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
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r)<>'object' or coalesce(r->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or
   coalesce(jsonb_typeof(r->'commits'),'')<>'number' or coalesce(r->>'commits','') !~ '^[0-9]{1,7}$' or
   coalesce(jsonb_typeof(r->'prs'),'')<>'number' or coalesce(r->>'prs','') !~ '^[0-9]{1,7}$' then raise exception 'GitHub 統計格式錯誤。' using errcode='22023'; end if;
  d:=(r->>'date')::date; c:=(r->>'commits')::int; n:=(r->>'prs')::int;
  if d<today-6 or d>today or c>1000000 or n>1000000 then raise exception '日期或貢獻數量超出範圍。' using errcode='22023'; end if;
  select * into b from territory_private.github_daily where github_id=p_github_id and usage_date=d for update;
  dc:=greatest(0,c-coalesce(b.commits,0)); dn:=greatest(0,n-coalesce(b.prs,0));
  target:=least(10000,100::bigint*greatest(c,coalesce(b.commits,0))+500::bigint*greatest(n,coalesce(b.prs,0)));
  addfp:=greatest(0,target-coalesce(b.credited,0));
  insert into territory_private.github_daily(github_id,usage_date,commits,prs,credited)
   values(p_github_id,d,greatest(c,coalesce(b.commits,0)),greatest(n,coalesce(b.prs,0)),target)
   on conflict(github_id,usage_date) do update set commits=excluded.commits,prs=excluded.prs,credited=excluded.credited;
  sumfp:=sumfp+addfp; commits_added:=commits_added+dc; prs_added:=prs_added+dn;
  if dc+dn=0 then duplicates:=duplicates+1; end if;
  if dc+dn>0 then details:=details||jsonb_build_array(jsonb_build_object('date',d,'tool','GitHub','model',dc||' commits / '||dn||' PR','added',addfp,'commits',dc,'prs',dn)); end if;
 end loop;
 update territory_private.github_accounts set last_sync=clock_timestamp() where player_id=p.id;
 event:=jsonb_build_object('id',eid,'date',floor(extract(epoch from clock_timestamp())*1000)::bigint,
  'playerId',p.id,'playerName',p.name,'delta',sumfp,'credited',sumfp,'duplicate',duplicates,'details',details,
  'commits',commits_added,'prs',prs_added,'source','github','mock',false);
 if sumfp>0 then
  update territory_private.players set pool=pool+sumfp,synced=synced+sumfp where id=p.id;
  insert into territory_private.sync_events(id,player_id,event) values(eid,p.id,event);
  perform territory_private.bump();
 end if;
 return jsonb_build_object('event',event,'pool',p.pool+sumfp,'login',p_login,'lastSync',clock_timestamp());
end $$;
revoke execute on function territory_private.github_status(),territory_private.github_credit(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function territory_private.github_status() to authenticated;
grant usage on schema territory_private to service_role;
grant execute on function territory_private.github_credit(uuid,text,text,jsonb) to service_role;
create function public.tt_github_status() returns jsonb language sql security invoker set search_path='' as $$ select territory_private.github_status(); $$;
create function public.tt_github_credit(p_user uuid,p_github_id text,p_login text,p_rows jsonb) returns jsonb language sql security invoker set search_path='' as $$ select territory_private.github_credit(p_user,p_github_id,p_login,p_rows); $$;
revoke execute on function public.tt_github_status(),public.tt_github_credit(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.tt_github_status() to authenticated;
grant execute on function public.tt_github_credit(uuid,text,text,jsonb) to service_role;
commit;
