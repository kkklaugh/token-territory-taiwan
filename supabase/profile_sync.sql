-- v0.4: opt-in profile link and administrator-verified daily cumulative Work/Codex usage.
-- Apply once AFTER schema.sql. No new claims are trusted based on player-supplied numbers.
begin;
create table territory_private.profile_claims (
 player_id uuid primary key references territory_private.players(id) on delete cascade,
 handle text not null check(handle ~ '^[a-z0-9][a-z0-9_.-]{0,63}$'),
 proof text not null unique,
 verified_at timestamptz,
 baseline_date date,
 usage_date date not null,
 baseline bigint check(baseline is null or baseline between 0 and 9007199254740991),
 requested_at timestamptz,
 request_id uuid not null default gen_random_uuid(),
 reviewed_at timestamptz,
 last_credited bigint not null default 0 check(last_credited between 0 and 250000),
 check((baseline is null)=(verified_at is null)),
 check((baseline_date is null)=(verified_at is null))
);
-- Pending claims cannot squat on a username; only a verified claim reserves it.
create unique index profile_verified_handle on territory_private.profile_claims(handle) where verified_at is not null;
create table territory_private.profile_daily (
 player_id uuid not null references territory_private.players(id) on delete cascade,
 usage_date date not null,
 total_tokens bigint not null check(total_tokens between 0 and 9007199254740991),
 primary key(player_id,usage_date)
);
alter table territory_private.profile_daily enable row level security;
revoke all on territory_private.profile_daily from public,anon,authenticated;
alter table territory_private.profile_claims enable row level security;
revoke all on territory_private.profile_claims from public,anon,authenticated;
create function territory_private.profile_json(p territory_private.profile_claims) returns jsonb
language sql stable set search_path='' as $$
 select case when p.player_id is null then null else jsonb_build_object(
 'handle',p.handle,'url','https://chatgpt.com/u/'||p.handle,'proof',p.proof,
 'verified',p.verified_at is not null,'pending',p.requested_at is not null,
 'baseline',p.baseline,'baselineDate',p.baseline_date,'usageDate',p.usage_date,'requestedAt',p.requested_at,'reviewedAt',p.reviewed_at,
 'lastCredited',p.last_credited) end;
$$;
create function territory_private.profile_state() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid; c territory_private.profile_claims;
begin
 select id into p from territory_private.players where auth_user=u;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 select * into c from territory_private.profile_claims where player_id=p;
 return territory_private.profile_json(c);
end $$;
create function territory_private.profile_request(p_handle text,p_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid; c territory_private.profile_claims; h text:=lower(btrim(p_handle)); today date := (clock_timestamp() at time zone 'Asia/Taipei')::date;
begin
 if h is null or h !~ '^[a-z0-9][a-z0-9_.-]{0,63}$' then raise exception '請輸入有效的 ChatGPT 個人檔案連結。' using errcode='22023'; end if;
 select id into p from territory_private.players where auth_user=u for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 select * into c from territory_private.profile_claims where player_id=p;
 if p_date is null or p_date<today-6 or p_date>today or (c.verified_at is null and p_date<>today) or
  (c.verified_at is not null and p_date<(c.verified_at at time zone 'Asia/Taipei')::date) then
   raise exception '日期須為已驗證後的最近七天；首次驗證請選今日。' using errcode='22023'; end if;
 if c.verified_at is not null and c.handle<>h then raise exception '已驗證的帳號不能任意更換，請聯絡管理者。' using errcode='22023'; end if;
 if exists(select 1 from territory_private.profile_claims where handle=h and verified_at is not null and player_id<>p) then
  raise exception '該個人檔案已由其他玩家驗證。' using errcode='22023'; end if;
 if c.player_id is null then
  insert into territory_private.profile_claims(player_id,handle,proof,requested_at,usage_date)
    values(p,h,'TT-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),clock_timestamp(),p_date) returning * into c;
 elsif c.handle<>h then
  update territory_private.profile_claims set handle=h,proof='TT-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
   requested_at=clock_timestamp(),usage_date=p_date,request_id=gen_random_uuid() where player_id=p returning * into c;
 elsif c.requested_at is null or c.usage_date<>p_date then
  update territory_private.profile_claims set requested_at=clock_timestamp(),usage_date=p_date,request_id=gen_random_uuid() where player_id=p returning * into c;
 end if;
 return territory_private.profile_json(c);
end $$;
create function territory_private.profile_cancel() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid; c territory_private.profile_claims;
begin
 select id into p from territory_private.players where auth_user=u for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 select * into c from territory_private.profile_claims where player_id=p;
 if c.verified_at is null then
  delete from territory_private.profile_claims where player_id=p;
  return null;
 end if;
 -- Cancel a pending refresh, retaining verified identity and anti-replay baseline.
 update territory_private.profile_claims set requested_at=null where player_id=p returning * into c;
 return territory_private.profile_json(c);
end $$;
-- Only the project database administrator can call this. NOT an authenticated-user RPC.
-- Reviewer must independently open the canonical public profile in ChatGPT, confirm the
-- exact verification string in the bio and exact cumulative Work/Codex count before running.
create function territory_private.review_profile(p_request uuid,p_handle text,p_proof text,p_date date,p_total bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c territory_private.profile_claims; p territory_private.players; pid uuid;
 d date:=(clock_timestamp() at time zone 'Asia/Taipei')::date;
 delta bigint:=0; credit bigint:=0; prior bigint:=0; old bigint:=0;
 eid uuid:=gen_random_uuid(); event jsonb;
begin
 if p_total is null or p_total<0 or p_total>9007199254740991 then raise exception '需核對精確的非負累計 Token 整數。' using errcode='22023'; end if;
 select player_id into pid from territory_private.profile_claims where request_id=p_request;
 if not found then raise exception '找不到同步申請。' using errcode='22023'; end if;
 -- Same lock order as deployment/CLI ingestion.
 select * into p from territory_private.players where id=pid for update;
 select * into c from territory_private.profile_claims where player_id=pid and request_id=p_request for update;
 if not found or c.requested_at is null or c.handle is distinct from lower(p_handle) or c.proof is distinct from p_proof or c.usage_date is distinct from p_date then
  raise exception '同步申請已完成、已取消或核對資訊不符。' using errcode='22023'; end if;
 if p_date<d-6 or p_date>d or (c.verified_at is null and p_date<>d) or
  (c.verified_at is not null and p_date<(c.verified_at at time zone 'Asia/Taipei')::date) then
  raise exception '申請日期已無效，首次驗證須核對今日數值。' using errcode='22023'; end if;
 select total_tokens into old from territory_private.profile_daily where player_id=pid and usage_date=p_date;
 if found and p_total<old then raise exception '累計用量下降；需人工調查，不降低基準。' using errcode='22023'; end if;
 if c.verified_at is not null then
  delta:=p_total-coalesce(old,0);
  select total_tokens into prior from territory_private.daily where player_id=pid and usage_date=p_date;
  prior:=coalesce(prior,0);
  credit:=least(delta,greatest(0,250000-prior));
 end if;
 -- First verified observation establishes a baseline, not historical free firepower.
 -- Always advance the baseline, including clipped excess, to prevent later replay.
 update territory_private.profile_claims set verified_at=coalesce(verified_at,clock_timestamp()),baseline=p_total,baseline_date=p_date,
  requested_at=null,reviewed_at=clock_timestamp(),last_credited=credit where player_id=pid;
 insert into territory_private.profile_daily values(pid,p_date,p_total) on conflict(player_id,usage_date) do update set total_tokens=excluded.total_tokens;
 -- Avoid double counting Codex log usage and lifetime Work/Codex statistics.
 delete from territory_private.sync_tokens where player_id=pid;
 if credit>0 then
  insert into territory_private.daily values(pid,p_date,prior+credit)
   on conflict(player_id,usage_date) do update set total_tokens=excluded.total_tokens;
  update territory_private.players set pool=pool+credit,synced=synced+credit where id=pid;
  event:=jsonb_build_object('id',eid,'date',floor(extract(epoch from clock_timestamp())*1000)::bigint,
   'playerId',pid,'playerName',p.name,'delta',delta,'credited',credit,'duplicate',0,'mock',false,
   'details',jsonb_build_array(jsonb_build_object('date',p_date,'tool','ChatGPT 個人檔案','model','Work / Codex','added',credit)));
  insert into territory_private.sync_events(id,player_id,event) values(eid,pid,event);
 end if;
 perform territory_private.bump();
 return jsonb_build_object('verified',true,'baseline',p_total,'delta',delta,'credited',credit,'pool',p.pool+credit);
end $$;
-- Restrict profile ownership operations by verified Google identity.
revoke execute on function territory_private.profile_json(territory_private.profile_claims),territory_private.profile_state(),
 territory_private.profile_request(text,date),territory_private.profile_cancel(),territory_private.review_profile(uuid,text,text,date,bigint)
 from public,anon,authenticated;
grant execute on function territory_private.profile_state(),territory_private.profile_request(text,date),territory_private.profile_cancel() to authenticated;
create function public.tt_profile_state() returns jsonb language sql security invoker set search_path='' as $$ select territory_private.profile_state(); $$;
create function public.tt_profile_request(p_handle text,p_date date) returns jsonb language sql security invoker set search_path='' as $$ select territory_private.profile_request(p_handle,p_date); $$;
create function public.tt_profile_cancel() returns jsonb language sql security invoker set search_path='' as $$ select territory_private.profile_cancel(); $$;
revoke execute on function public.tt_profile_state(),public.tt_profile_request(text,date),public.tt_profile_cancel() from public,anon,authenticated;
grant execute on function public.tt_profile_state(),public.tt_profile_request(text,date),public.tt_profile_cancel() to authenticated;
create or replace function territory_private.issue_token() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=territory_private.require_google(); p uuid; raw text; expires timestamptz;
begin
 select id into p from territory_private.players where auth_user=u for update;
 if not found then raise exception '請先登入戰局。' using errcode='28000'; end if;
 if exists(select 1 from territory_private.profile_claims where player_id=p and verified_at is not null) then raise exception '已採用 ChatGPT 個人檔案同步，不可重複認列 CLI。' using errcode='22023'; end if;
 -- 244 bits from two random UUIDv4s. The plaintext is returned once, never stored.
 raw:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 expires:=clock_timestamp()+interval '15 minutes';
 insert into territory_private.sync_tokens(player_id,token_hash,expires_at) values(p,encode(sha256(convert_to(raw,'UTF8')),'hex'),expires)
 on conflict(player_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
 return jsonb_build_object('token',raw,'expires',floor(extract(epoch from expires)*1000)::bigint);
end $$;
create or replace function territory_private.sync_usage(p_token text,p_rows jsonb) returns jsonb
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
 if exists(select 1 from territory_private.profile_claims where player_id=pid and verified_at is not null) then raise exception '已採用 ChatGPT 個人檔案同步，不可重複認列 CLI。' using errcode='22023'; end if;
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
commit;
