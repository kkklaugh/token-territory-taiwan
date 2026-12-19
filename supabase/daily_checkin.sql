-- v0.6.1 — requires github_lifetime.sql (and all earlier migrations).
-- Additive: preserve all balances, players and existing GitHub / battle history.
begin;

create table territory_private.checkin_days(
 player_id uuid not null references territory_private.players(id) on delete cascade,
 activity_date date not null,
 checked_in_at timestamptz,
 credited bigint not null default 0 check (credited >= 0 and credited <= 9007199254740991),
 primary key(player_id,activity_date),
 check(credited=0 or checked_in_at is not null)
);
alter table territory_private.checkin_days enable row level security;
revoke all on territory_private.checkin_days from public,anon,authenticated;

-- Successful server-verified GitHub sync counts as activity even when it earns zero FP.
-- Record last_sync before it can be replaced by a later day's sync.
create function territory_private.record_checkin_github_activity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.last_sync is not null and new.last_sync is distinct from old.last_sync then
  insert into territory_private.checkin_days(player_id,activity_date)
  values(new.player_id,(new.last_sync at time zone 'Asia/Taipei')::date)
  on conflict(player_id,activity_date) do nothing;
 end if;
 return new;
end $$;
revoke execute on function territory_private.record_checkin_github_activity() from public,anon,authenticated;
create trigger tt_record_checkin_github_activity after update of last_sync on territory_private.github_accounts
 for each row execute function territory_private.record_checkin_github_activity();

-- Preserve the latest pre-migration sync date, including zero-credit syncs, without awarding any FP.
insert into territory_private.checkin_days(player_id,activity_date)
 select player_id,(last_sync at time zone 'Asia/Taipei')::date from territory_private.github_accounts where last_sync is not null
 on conflict(player_id,activity_date) do nothing;

-- Internal helper. Only the authenticated, identity-scoped status/action wrappers can call it.
create function territory_private.checkin_view(p_player uuid,p_today date) returns jsonb
language plpgsql set search_path='' as $$
declare start_today timestamptz:=p_today::timestamp at time zone 'Asia/Taipei';
 start_yesterday timestamptz:=(p_today-1)::timestamp at time zone 'Asia/Taipei';
 active_yesterday boolean; checked boolean; award bigint;
begin
 select exists(select 1 from territory_private.checkin_days where player_id=p_player and activity_date=p_today-1)
 or exists(select 1 from territory_private.battles where player_id=p_player and created_at>=start_yesterday and created_at<start_today)
 or exists(select 1 from territory_private.sync_events where player_id=p_player and created_at>=start_yesterday and created_at<start_today)
 or exists(select 1 from territory_private.players where id=p_player and created_at>=start_yesterday and created_at<start_today)
 into active_yesterday;
 select checked_in_at is not null,credited into checked,award
 from territory_private.checkin_days where player_id=p_player and activity_date=p_today;
 return jsonb_build_object('date',p_today,'reward',500,'yesterdayActive',active_yesterday,
  'checkedIn',coalesce(checked,false),'eligible',active_yesterday and not coalesce(checked,false),'credited',coalesce(award,0));
end $$;
revoke execute on function territory_private.checkin_view(uuid,date) from public,anon,authenticated;

create function territory_private.checkin_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid;
begin
 select id into p from territory_private.players where auth_user=u;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 return territory_private.checkin_view(p,(clock_timestamp() at time zone 'Asia/Taipei')::date);
end $$;

-- Lock the same player row as deploy and GitHub credit. The client supplies neither date nor FP.
create function territory_private.checkin() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p territory_private.players%rowtype;
 stamp timestamptz; today date; status jsonb; award bigint:=0; eid uuid:=gen_random_uuid(); evt jsonb:=null;
begin
 select * into p from territory_private.players where auth_user=u for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 stamp:=clock_timestamp(); today:=(stamp at time zone 'Asia/Taipei')::date;
 status:=territory_private.checkin_view(p.id,today);
 if (status->>'checkedIn')::boolean then
  return jsonb_build_object('status',status,'event',null,'game',territory_private.snapshot(p.id));
 end if;
 if (status->>'eligible')::boolean then award:=(status->>'reward')::bigint; end if;
 if award>0 and (p.pool>9007199254740991-award or p.synced>9007199254740991-award) then
  raise exception '火力數值已達上限，請聯絡管理員。' using errcode='22023';
 end if;
 insert into territory_private.checkin_days(player_id,activity_date,checked_in_at,credited)
 values(p.id,today,stamp,award)
 on conflict(player_id,activity_date) do update set checked_in_at=excluded.checked_in_at,credited=excluded.credited
 where territory_private.checkin_days.checked_in_at is null;
 if not found then
  return jsonb_build_object('status',territory_private.checkin_view(p.id,today),'event',null,'game',territory_private.snapshot(p.id));
 end if;
 if award>0 then
  evt:=jsonb_build_object('id',eid,'date',floor(extract(epoch from stamp)*1000)::bigint,
   'playerId',p.id,'playerName',p.name,'delta',award,'credited',award,'duplicate',0,'source','checkin','mock',false,
   'details',jsonb_build_array(jsonb_build_object('date',today,'tool','每日簽到','model','基礎補給','added',award)));
  update territory_private.players set pool=pool+award,synced=synced+award where id=p.id;
  insert into territory_private.sync_events(id,player_id,created_at,event) values(eid,p.id,stamp,evt);
  perform territory_private.bump();
 end if;
 return jsonb_build_object('status',territory_private.checkin_view(p.id,today),'event',evt,'game',territory_private.snapshot(p.id));
end $$;

revoke execute on function territory_private.checkin_status(),territory_private.checkin() from public,anon,authenticated;
grant execute on function territory_private.checkin_status(),territory_private.checkin() to authenticated;
create function public.tt_checkin_status() returns jsonb
 language sql security invoker set search_path='' as $$ select territory_private.checkin_status(); $$;
create function public.tt_checkin() returns jsonb
 language sql security invoker set search_path='' as $$ select territory_private.checkin(); $$;
revoke execute on function public.tt_checkin_status(),public.tt_checkin() from public,anon,authenticated;
grant execute on function public.tt_checkin_status(),public.tt_checkin() to authenticated;
commit;
