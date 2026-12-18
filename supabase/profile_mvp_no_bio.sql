-- v0.4.1: user-approved MVP: no bio proof; first actual day credit, same-day dedupe; administrator only.
begin;
create or replace function territory_private.review_profile(p_request uuid,p_handle text,p_proof text,p_date date,p_total bigint)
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
  raise exception '申請日期已無效，首次同步須核對今日數值。' using errcode='22023'; end if;
 select total_tokens into old from territory_private.profile_daily where player_id=pid and usage_date=p_date;
 if found and p_total<old then raise exception '累計用量下降；需人工調查，不降低基準。' using errcode='22023'; end if;
 select total_tokens into prior from territory_private.daily where player_id=pid and usage_date=p_date;
 prior:=coalesce(prior,0);
 -- MVP: credit the first independently observed current-day usage, without a bio check.
 -- Conservatively subtract any same-day CLI credit on first import to prevent overlapping counts.
 delta:=greatest(0,p_total-coalesce(old,case when c.verified_at is null then prior else 0 end));
 credit:=least(delta,greatest(0,250000-prior));
 -- The proof parameter is only the server-side request correlation value, not a bio requirement.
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
revoke execute on function territory_private.review_profile(uuid,text,text,date,bigint) from public,anon,authenticated;
commit;
