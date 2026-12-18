-- Token Territory v0.3: dedicated database, run once in an empty Supabase project.
begin;
create schema territory_private;
revoke all on schema territory_private from public, anon, authenticated;
grant usage on schema territory_private to anon, authenticated;
create table territory_private.players (
 id uuid primary key default gen_random_uuid(),
 auth_user uuid not null unique references auth.users(id) on delete cascade,
 name text not null unique default ('Agent-' || substr(replace(gen_random_uuid()::text,'-',''),1,12)),
 team text not null check (team in ('blue','white','green','red')),
 pool bigint not null default 0 check (pool between 0 and 9007199254740991),
 synced bigint not null default 0 check (synced between 0 and 9007199254740991),
 created_at timestamptz not null default now()
);
create table territory_private.regions (
 id text primary key, name text not null, ordinal int not null unique,
 level text not null check (level in ('county','township')), parent_id text,
 population int not null check(population >= 0),
 initial_defense bigint not null check(initial_defense > 0),
 owner text check(owner in ('blue','white','green','red')),
 current_defense bigint not null check(current_defense > 0),
 forces jsonb not null default '{"blue":0,"white":0,"green":0,"red":0}'
);
create table territory_private.battles (
 id uuid primary key default gen_random_uuid(), player_id uuid not null, request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(), event jsonb not null,
 unique(player_id,request_id)
);
create index battles_recent on territory_private.battles(created_at desc);
create index battles_player on territory_private.battles(player_id,created_at desc);
create table territory_private.sync_events (
 id uuid primary key default gen_random_uuid(), player_id uuid not null,
 created_at timestamptz not null default clock_timestamp(), event jsonb not null
);
create index sync_events_recent on territory_private.sync_events(created_at desc);
create index sync_events_player on territory_private.sync_events(player_id,created_at desc);
create table territory_private.sync_tokens (
 player_id uuid primary key references territory_private.players(id) on delete cascade,
 token_hash text not null unique, expires_at timestamptz not null
);
create table territory_private.baselines (
 player_id uuid not null references territory_private.players(id) on delete cascade,
 device_id text not null, usage_date date not null, tool text not null, model text not null,
 total_tokens bigint not null check(total_tokens>=0),
 primary key (player_id,device_id,usage_date,tool,model)
);
create table territory_private.daily (
 player_id uuid not null references territory_private.players(id) on delete cascade,
 usage_date date not null, total_tokens bigint not null check(total_tokens between 0 and 250000),
 primary key(player_id,usage_date)
);
-- Read only revision signal; no private data is broadcast.
create table public.tt_revision(id int primary key check (id=1), revision bigint not null default 0);
insert into public.tt_revision(id) values(1);
alter table public.tt_revision enable row level security;
revoke all on public.tt_revision from public,anon,authenticated;
grant select on public.tt_revision to authenticated;
create policy tt_revision_read on public.tt_revision for select to authenticated using (
 (select auth.uid()) is not null and (select auth.jwt()->'app_metadata'->>'provider')='google'
);
-- Private tables have no client grants; RLS is defense in depth.
do $$
declare t text;
begin
 foreach t in array array['players','regions','battles','sync_events','sync_tokens','baselines','daily'] loop
  execute format('alter table territory_private.%I enable row level security', t);
  execute format('revoke all on territory_private.%I from public, anon, authenticated', t);
 end loop;
end $$;
insert into territory_private.regions(id,name,ordinal,level,parent_id,population,initial_defense,current_defense) values
('keelung','基隆市',0,'county',null,359836,500,500),
('taipei','臺北市',1,'county',null,2439507,2440,2440),
('new-taipei','新北市',2,'county',null,4044831,4045,4045),
('taoyuan','桃園市',3,'county',null,2355106,2356,2356),
('hsinchu-city','新竹市',4,'county',null,455740,500,500),
('hsinchu','新竹縣',5,'county',null,597235,598,598),
('miaoli','苗栗縣',6,'county',null,531172,532,532),
('taichung','臺中市',7,'county',null,2868465,2869,2869),
('changhua','彰化縣',8,'county',null,1210206,1211,1211),
('nantou','南投縣',9,'county',null,467881,500,500),
('yunlin','雲林縣',10,'county',null,650989,651,651),
('chiayi-city','嘉義市',11,'county',null,261592,500,500),
('chiayi','嘉義縣',12,'county',null,473181,500,500),
('tainan','臺南市',13,'county',null,1852477,1853,1853),
('kaohsiung','高雄市',14,'county',null,2718545,2719,2719),
('pingtung','屏東縣',15,'county',null,782256,783,783),
('yilan','宜蘭縣',16,'county',null,449336,500,500),
('hualien','花蓮縣',17,'county',null,312807,500,500),
('taitung','臺東縣',18,'county',null,208320,500,500),
('penghu','澎湖縣',19,'county',null,106716,500,500),
('kinmen','金門縣',20,'county',null,139313,500,500),
('lienchiang','連江縣',21,'county',null,13621,500,500);
-- Helpers live in an unexposed schema. All functions explicitly restrict execution below.
create function territory_private.require_google() returns uuid
language plpgsql stable security invoker set search_path='' as $$
declare u uuid := auth.uid();
begin
 if u is null or coalesce(auth.jwt()->'app_metadata'->>'provider','') <> 'google' then
  raise exception '請使用 Google 帳號登入。' using errcode='28000';
 end if;
 return u;
end $$;
create function territory_private.bump() returns void language sql set search_path='' as $$
 update public.tt_revision set revision=revision+1 where id=1;
$$;
create function territory_private.snapshot(p_player uuid) returns jsonb
language sql set search_path='' as $$
 select jsonb_build_object('version',3,'revision',(select revision from public.tt_revision where id=1),
 'playerCount',(select count(*) from territory_private.players),
 'regions',coalesce((select jsonb_agg(to_jsonb(r)-'ordinal' order by ordinal) from territory_private.regions r),'[]'::jsonb),
 'players',coalesce((select jsonb_agg(to_jsonb(p) order by p.mine desc,p.synced desc,p.id) from (
  select id,name,team,pool,synced,(id=p_player) as mine,
   case team when 'blue' then '#4d9cff' when 'white' then '#f1f2f4' when 'green' then '#4cd6a9' else '#f48383' end as color
   from territory_private.players order by (id=p_player) desc,synced desc,id limit 200
 ) p),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(b.event order by b.created_at desc,b.id) from (
  select id,event,created_at from territory_private.battles order by created_at desc,id limit 30
 ) b),'[]'::jsonb),
 'syncHistory',coalesce((select jsonb_agg(s.event order by s.created_at desc,s.id) from (
  select id,event,created_at from territory_private.sync_events order by created_at desc,id limit 20
 ) s),'[]'::jsonb));
$$;
-- New Google identity joins once. Subsequent sessions on any device resolve the same player.
create function territory_private.state() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid; assigned text;
begin
 select id into p from territory_private.players where auth_user=u;
 if p is null then
  assigned := (array['blue','white','green','red'])[1+floor(random()*4)::int];
  insert into territory_private.players(auth_user,team) values(u,assigned)
    on conflict(auth_user) do nothing returning id into p;
  if p is not null then perform territory_private.bump();
  else select id into p from territory_private.players where auth_user=u; end if;
 end if;
 return jsonb_build_object('me',p,'game',territory_private.snapshot(p));
end $$;
create function territory_private.deploy(p_region text,p_amount bigint,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=territory_private.require_google(); p territory_private.players%rowtype; r territory_private.regions%rowtype;
 event jsonb; eid uuid:=gen_random_uuid(); before_force bigint; required bigint; new_force bigint; win boolean; friendly boolean;
 new_owner text; outcome text; after_defense bigint; new_forces jsonb;
begin
 if p_amount is null or p_amount<=0 or p_amount>9007199254740991 or p_request is null then
  raise exception '請投入正整數火力。' using errcode='22023'; end if;
 -- Lock in consistent order: account first, then county; prevents overspend and lost updates.
 select * into p from territory_private.players where auth_user=u for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 select b.event into event from territory_private.battles b where b.player_id=p.id and b.request_id=p_request;
 if found then return jsonb_build_object('game',territory_private.snapshot(p.id),'event',event); end if;
 if p_amount>p.pool then raise exception '火力池不足。' using errcode='22023'; end if;
 select * into r from territory_private.regions where id=p_region for update;
 if not found then raise exception '找不到行政區。' using errcode='22023'; end if;
 friendly:=coalesce(r.owner=p.team,false);
 before_force:=(r.forces->>p.team)::bigint;
 required:=case when friendly then 1 else greatest(1,(case when r.owner is null then r.initial_defense else r.current_defense+1 end)-before_force) end;
 new_force:=before_force+p_amount;
 if new_force>9007199254740991 then raise exception '防禦值超過上限。' using errcode='22023'; end if;
 new_forces:=jsonb_set(r.forces,array[p.team],to_jsonb(new_force));
 win:=friendly or p_amount>=required;
 new_owner:=case when win then p.team else r.owner end;
 outcome:=case when friendly then 'reinforce' when win and r.owner is null then 'capture' when win then 'steal' else 'fail' end;
 after_defense:=case when new_owner is null then r.initial_defense else (new_forces->>new_owner)::bigint end;
 update territory_private.players set pool=pool-p_amount where id=p.id;
 update territory_private.regions set owner=new_owner,forces=new_forces,current_defense=after_defense where id=r.id;
 event:=jsonb_build_object('id',eid,'date',floor(extract(epoch from clock_timestamp())*1000)::bigint,
 'regionId',r.id,'regionName',r.name,'playerId',p.id,'playerName',p.name,'team',p.team,'previousOwner',r.owner,
 'outcome',outcome,'amount',p_amount,'threshold',required,'defenseBefore',r.current_defense,'defenseAfter',after_defense,
 'poolAfter',p.pool-p_amount,'gap',case when friendly then 0 else p_amount-required end,
 'teamBefore',before_force,'teamAfter',new_force,'ownerAfter',new_owner,'forces',new_forces);
 insert into territory_private.battles(id,player_id,request_id,event) values(eid,p.id,p_request,event);
 perform territory_private.bump();
 return jsonb_build_object('game',territory_private.snapshot(p.id),'event',event);
end $$;
create function territory_private.issue_token() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid; raw text; expires timestamptz;
begin
 select id into p from territory_private.players where auth_user=u for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 -- 244 bits from two random UUIDv4s. The plaintext is returned once, never stored.
 raw:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 expires:=clock_timestamp()+interval '15 minutes';
 insert into territory_private.sync_tokens(player_id,token_hash,expires_at) values(p,encode(sha256(convert_to(raw,'UTF8')),'hex'),expires)
 on conflict(player_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
 return jsonb_build_object('token',raw,'expires',floor(extract(epoch from expires)*1000)::bigint);
end $$;
create function territory_private.revoke_token() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid;
begin
 select id into p from territory_private.players where auth_user=u for update;
 delete from territory_private.sync_tokens where player_id=p;
 return '{"ok":true}'::jsonb;
end $$;
-- This endpoint authorizes ONLY via a valid short-lived sync credential, never a supplied player id.
-- The entire batch is atomic; a rejected row rolls back earlier rows. Replays cannot add credit.
create function territory_private.sync_usage(p_token text,p_rows jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 pid uuid; p territory_private.players%rowtype; th text; rowval jsonb;
 today date := (clock_timestamp() at time zone 'Asia/Taipei')::date;
 d date; t text; m text; dev text; ins bigint; outs bigint; total bigint; old bigint; inc bigint; prior bigint;
 delta bigint:=0; duplicates int:=0; details jsonb:='[]'; eid uuid:=gen_random_uuid(); event jsonb;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception '同步 Token 無效或已過期。' using errcode='28000'; end if;
 th:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 select player_id into pid from territory_private.sync_tokens where token_hash=th and expires_at>clock_timestamp();
 if not found then raise exception '同步 Token 無效或已過期。' using errcode='28000'; end if;
 select * into p from territory_private.players where id=pid for update;
 if not found or not exists(select 1 from territory_private.sync_tokens where player_id=pid and token_hash=th and expires_at>clock_timestamp()) then
  raise exception '同步 Token 無效或已過期。' using errcode='28000'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception '需提供統計陣列。' using errcode='22023'; end if;
 if jsonb_array_length(p_rows) not between 1 and 300 or octet_length(p_rows::text)>250000 then
  raise exception '需提供 1–300 筆每日統計。' using errcode='22023'; end if;
 for rowval in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(rowval)<>'object' then raise exception '統計格式不正確。' using errcode='22023'; end if;
  if exists(select 1 from jsonb_object_keys(rowval) k where k not in('date','tool','model','input_tokens','output_tokens','total_tokens','device_id','session_hash')) then
    raise exception '資料含非允許欄位。' using errcode='22023'; end if;
  if coalesce(jsonb_typeof(rowval->'date'),'')<>'string' or coalesce(rowval->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '日期格式錯誤。' using errcode='22023'; end if;
  d:=(rowval->>'date')::date;
  if d<today-6 or d>today then raise exception '日期需為最近七天（臺灣時區）。' using errcode='22023'; end if;
  t:=rowval->>'tool'; m:=rowval->>'model'; dev:=coalesce(rowval->>'device_id',rowval->>'session_hash');
  if coalesce(jsonb_typeof(rowval->'tool'),'')<>'string' or coalesce(jsonb_typeof(rowval->'model'),'')<>'string'
   or t is null or t not in('codex','claude-code','gemini-cli') or m is null or m !~ '^[a-zA-Z0-9._:/-]{1,100}$'
   or dev is null or dev !~ '^[a-zA-Z0-9_-]{8,128}$'
   or coalesce(jsonb_typeof(coalesce(rowval->'device_id',rowval->'session_hash')),'')<>'string' then
   raise exception '工具、模型或裝置識別碼格式錯誤。' using errcode='22023'; end if;
  if exists(select 1 from unnest(array['input_tokens','output_tokens','total_tokens']) k where
   coalesce(jsonb_typeof(rowval->k),'')<>'number' or coalesce(rowval->>k,'') !~ '^[0-9]{1,11}$') then
   raise exception 'Token 必須為非負整數。' using errcode='22023'; end if;
  ins:=(rowval->>'input_tokens')::bigint; outs:=(rowval->>'output_tokens')::bigint; total:=(rowval->>'total_tokens')::bigint;
  if ins+outs<>total or total>10000000000 then raise exception 'Token 數值不一致。' using errcode='22023'; end if;
  select total_tokens into old from territory_private.baselines where player_id=pid and device_id=dev and usage_date=d and tool=t and model=m;
  inc:=greatest(0,total-coalesce(old,0));
  if inc=0 then duplicates:=duplicates+1; continue; end if;
  select total_tokens into prior from territory_private.daily where player_id=pid and usage_date=d;
  prior:=coalesce(prior,0)+inc;
  if prior>250000 then raise exception '超過單日增量上限 250,000 Token，整批未認列。' using errcode='22023'; end if;
  insert into territory_private.daily values(pid,d,prior) on conflict(player_id,usage_date) do update set total_tokens=excluded.total_tokens;
  insert into territory_private.baselines values(pid,dev,d,t,m,total)
    on conflict(player_id,device_id,usage_date,tool,model) do update set total_tokens=excluded.total_tokens;
  delta:=delta+inc;
  details:=details||jsonb_build_array(jsonb_build_object('date',d,'tool',t,'model',m,'added',inc));
 end loop;
 event:=jsonb_build_object('id',eid,'date',floor(extract(epoch from clock_timestamp())*1000)::bigint,'playerId',pid,'playerName',p.name,
  'delta',delta,'credited',delta,'duplicate',duplicates,'details',details,'mock',false);
 if delta>0 then
  update territory_private.players set pool=pool+delta,synced=synced+delta where id=pid;
  insert into territory_private.sync_events(id,player_id,event) values(eid,pid,event);
  perform territory_private.bump();
 end if;
 return jsonb_build_object('event',event,'pool',p.pool+delta);
end $$;
-- Restrict defaults BEFORE exposing invoker wrappers. No direct table mutation privileges.
revoke execute on all functions in schema territory_private from public,anon,authenticated;
grant execute on function territory_private.state(),territory_private.deploy(text,bigint,uuid),territory_private.issue_token(),territory_private.revoke_token() to authenticated;
grant execute on function territory_private.sync_usage(text,jsonb) to anon,authenticated;
create function public.tt_state() returns jsonb language sql security invoker set search_path='' as $$ select territory_private.state(); $$;
create function public.tt_deploy(p_region text,p_amount bigint,p_request uuid) returns jsonb language sql security invoker set search_path='' as $$ select territory_private.deploy(p_region,p_amount,p_request); $$;
create function public.tt_issue_token() returns jsonb language sql security invoker set search_path='' as $$ select territory_private.issue_token(); $$;
create function public.tt_revoke_token() returns jsonb language sql security invoker set search_path='' as $$ select territory_private.revoke_token(); $$;
create function public.tt_sync(p_token text,p_rows jsonb) returns jsonb language sql security invoker set search_path='' as $$ select territory_private.sync_usage(p_token,p_rows); $$;
revoke execute on function public.tt_state(),public.tt_deploy(text,bigint,uuid),public.tt_issue_token(),public.tt_revoke_token(),public.tt_sync(text,jsonb) from public,anon,authenticated;
grant execute on function public.tt_state(),public.tt_deploy(text,bigint,uuid),public.tt_issue_token(),public.tt_revoke_token() to authenticated;
grant execute on function public.tt_sync(text,jsonb) to anon,authenticated;
-- Realtime publication (Supabase provides it; local Postgres test may omit it).
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  alter publication supabase_realtime add table public.tt_revision;
 end if;
end $$;
commit;
