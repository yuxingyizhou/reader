-- Quiet Reading Room: apply as the Supabase migration owner, never from a browser.
-- Reapplication is non-destructive. The only clock is PostgreSQL clock_timestamp().
begin;
create schema if not exists reading_private;
revoke all on schema reading_private from public, anon, authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 24 and nickname = btrim(nickname)),
  avatar text not null default 'fox' check (avatar in ('fox','bear')),
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40 and name=btrim(name)),
  capacity integer not null check (capacity in (1,10)),
  visibility text not null check (visibility in ('public','invite','private')),
  owner_id uuid references public.profiles(id) on delete set null,
  invite_version uuid not null default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  check ((capacity=1 and visibility='private') or (capacity=10 and visibility in ('public','invite')))
);
create unique index if not exists rooms_one_solo_per_user on public.rooms(owner_id) where capacity=1;
create unique index if not exists rooms_one_shared_per_user on public.rooms(owner_id) where capacity=10 and owner_id is not null;
create table if not exists public.room_seats (
  room_id uuid not null references public.rooms(id) on delete cascade,
  seat_no integer not null check (seat_no between 1 and 10),
  visit_id uuid unique,
  primary key(room_id,seat_no)
);
create table if not exists public.reading_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  room_id uuid not null references public.rooms(id),
  seat_no integer not null,
  client_id uuid not null,
  epoch uuid not null default gen_random_uuid(),
  seq integer not null default 0 check (seq>=0),
  state text not null default 'reading' check (state in ('reading','resting','prompt')),
  started_at timestamptz not null default clock_timestamp(),
  last_confirmed_at timestamptz not null default clock_timestamp(),
  last_activity_at timestamptz not null default clock_timestamp(),
  idle_prompt_at timestamptz,
  resting_at timestamptz,
  lease_until timestamptz not null default (clock_timestamp()+interval '45 seconds'),
  ended_at timestamptz,
  end_reason text,
  foreign key(room_id,seat_no) references public.room_seats(room_id,seat_no) deferrable initially deferred
);
create unique index if not exists reading_visits_one_active_user on public.reading_visits(user_id) where ended_at is null;
create unique index if not exists reading_visits_one_active_seat on public.reading_visits(room_id,seat_no) where ended_at is null;
create index if not exists reading_visits_active_room on public.reading_visits(room_id) where ended_at is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='room_seats_visit_fk' and conrelid='public.room_seats'::regclass) then
    alter table public.room_seats add constraint room_seats_visit_fk foreign key(visit_id) references public.reading_visits(id) on delete set null deferrable initially deferred;
  end if;
end $$;
create table if not exists public.reading_segments (
  visit_id uuid not null references public.reading_visits(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  epoch uuid not null,
  seq integer not null,
  part integer not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  reading_day date not null,
  seconds numeric(14,3) not null check (seconds>0 and seconds<=20),
  primary key(visit_id,epoch,seq,part),
  check (ended_at>started_at)
);
create index if not exists reading_segments_user_day on public.reading_segments(user_id,reading_day);
create table if not exists reading_private.invitations (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  token_hash text not null unique,
  version uuid not null,
  created_at timestamptz not null default clock_timestamp()
);
create table if not exists reading_private.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  invite_version uuid not null,
  primary key(room_id,user_id)
);
create table if not exists reading_private.command_receipts (
  visit_id uuid not null references public.reading_visits(id) on delete cascade,
  epoch uuid not null, seq integer not null,
  action text not null, seat_no integer, activity boolean not null,
  response jsonb not null,
  primary key(visit_id,epoch,seq)
);
create table if not exists reading_private.rate_limits (
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null, window_at timestamptz not null, requests integer not null,
  primary key(user_id,action)
);

insert into public.rooms(id,name,capacity,visibility)
values('00000000-0000-4000-8000-000000000001','窗边共读书房',10,'public') on conflict(id) do nothing;
insert into public.room_seats(room_id,seat_no)
select r.id,generate_series(1,r.capacity) from public.rooms r on conflict do nothing;
set constraints all immediate;

create or replace function reading_private.require_user() returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
  if u is null or not exists(select 1 from auth.users where id=u) then raise exception 'UNAUTHENTICATED'; end if;
  return u;
end $$;

create or replace function reading_private.rate_guard(p_user uuid,p_action text,p_limit integer,p_now timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into reading_private.rate_limits(user_id,action,window_at,requests) values(p_user,p_action,p_now,1)
  on conflict(user_id,action) do update set
    requests=case when excluded.window_at-reading_private.rate_limits.window_at>=interval '1 minute' then 1 else reading_private.rate_limits.requests+1 end,
    window_at=case when excluded.window_at-reading_private.rate_limits.window_at>=interval '1 minute' then excluded.window_at else reading_private.rate_limits.window_at end
  returning requests into n;
  if n>p_limit then raise exception 'RATE_LIMITED'; end if;
end $$;

create or replace function reading_private.total_seconds(p_user uuid,p_visit uuid default null) returns numeric
language sql stable security definer set search_path='' as $$
  select coalesce(sum(s.seconds),0) from public.reading_segments s where s.user_id=p_user and (p_visit is null or s.visit_id=p_visit)
$$;
create or replace function reading_private.profile_json(p_user uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',p.id,'nickname',p.nickname,'avatar',p.avatar,'totalSeconds',reading_private.total_seconds(p.id))
  from public.profiles p where p.id=p_user
$$;
create or replace function reading_private.can_read_room(p_room uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(
    select 1 from public.rooms r where r.id=p_room and (
      r.visibility='public' or r.owner_id=auth.uid() or (
        r.visibility='invite' and exists(select 1 from reading_private.room_members m
          join reading_private.invitations i on i.room_id=m.room_id and i.version=m.invite_version
          where m.room_id=r.id and m.user_id=auth.uid() and m.invite_version=r.invite_version)
      )
    )
  )
$$;

create or replace function reading_private.authorize_room(p_room uuid,p_invite text default null) returns void
language plpgsql security definer set search_path='' as $$
declare r public.rooms%rowtype; u uuid:=reading_private.require_user();
begin
  select * into r from public.rooms where id=p_room;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.owner_id=u or r.visibility='public' then return; end if;
  if r.visibility='private' then raise exception 'FORBIDDEN'; end if;
  -- A supplied invalid/stale credential must not silently reuse an older membership.
  if p_invite is not null then
    if length(p_invite)>256 or not exists(select 1 from reading_private.invitations i where i.room_id=r.id
      and i.version=r.invite_version and i.token_hash=encode(sha256(convert_to(p_invite,'UTF8')),'hex')) then raise exception 'INVITE_INVALID'; end if;
    if not exists(select 1 from public.profiles where id=u) then raise exception 'PROFILE_REQUIRED'; end if;
    insert into reading_private.room_members(room_id,user_id,invite_version) values(r.id,u,r.invite_version)
      on conflict(room_id,user_id) do update set invite_version=excluded.invite_version;
  elsif not reading_private.can_read_room(r.id) then raise exception 'INVITE_INVALID'; end if;
end $$;

create or replace function reading_private.room_json(p_room uuid,p_now timestamptz) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',r.id,'name',r.name,'capacity',r.capacity,'visibility',r.visibility,'ownerId',r.owner_id,
    'occupied',(select count(*) from public.room_seats s join public.reading_visits v on v.id=s.visit_id
      where s.room_id=r.id and v.ended_at is null and v.lease_until>p_now
        and (v.state<>'resting' or v.resting_at+interval '5 minutes'>p_now)
        and (v.state<>'prompt' or v.idle_prompt_at+interval '15 minutes'>p_now)))
  from public.rooms r where r.id=p_room
$$;

create or replace function reading_private.credit_interval(p_visit uuid,p_seq integer,p_start timestamptz,p_end timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare v public.reading_visits%rowtype; a timestamptz:=p_start; b timestamptz; n integer:=0;
begin
  if p_end<=p_start or p_end-p_start>interval '20 seconds' then return; end if;
  select * into strict v from public.reading_visits where id=p_visit;
  while a<p_end loop
    b:=least(p_end,((a at time zone 'Asia/Shanghai')::date+1)::timestamp at time zone 'Asia/Shanghai');
    if round(extract(epoch from b-a)::numeric,3)>0 then
      insert into public.reading_segments(visit_id,user_id,epoch,seq,part,started_at,ended_at,reading_day,seconds)
      values(v.id,v.user_id,v.epoch,p_seq,n,a,b,(a at time zone 'Asia/Shanghai')::date,round(extract(epoch from b-a)::numeric,3))
      on conflict(visit_id,epoch,seq,part) do nothing;
    end if;
    a:=b; n:=n+1;
  end loop;
end $$;

create or replace function reading_private.emit_change(p_room uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
begin
  -- realtime.send inserts into the database transaction; rollback emits nothing.
  -- Never broadcast invite credentials or another reader's ledger/visit epoch.
  perform realtime.send(jsonb_build_object('roomId',p_room,'reason',p_reason,'serverNow',clock_timestamp()),'snapshot_changed','room:'||p_room::text,true);
end $$;
create or replace function reading_private.end_visit(p_visit uuid,p_now timestamptz,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare r uuid;
begin
  update public.reading_visits set ended_at=p_now,end_reason=p_reason where id=p_visit and ended_at is null returning room_id into r;
  if r is not null then
    update public.room_seats set visit_id=null where visit_id=p_visit;
    perform reading_private.emit_change(r,p_reason);
  end if;
end $$;
create or replace function reading_private.maintain_room(p_room uuid,p_now timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare v public.reading_visits%rowtype; deadline timestamptz;
begin
  -- All seat writers first lock the user profile, then the room. Cleanup never takes
  -- another user's profile lock, so it cannot reverse that lock order.
  perform 1 from public.rooms where id=p_room for update;
  for v in select * from public.reading_visits where room_id=p_room and ended_at is null for update loop
    if v.lease_until<=p_now then perform reading_private.end_visit(v.id,p_now,'lease_expired');
    elsif v.state='resting' and v.resting_at+interval '5 minutes'<=p_now then perform reading_private.end_visit(v.id,p_now,'rest_expired');
    elsif v.state='prompt' and v.idle_prompt_at+interval '15 minutes'<=p_now then perform reading_private.end_visit(v.id,p_now,'idle_expired');
    elsif v.state='reading' and v.last_activity_at+interval '2 hours'<=p_now then
      deadline:=v.last_activity_at+interval '2 hours';
      if deadline+interval '15 minutes'<=p_now then perform reading_private.end_visit(v.id,p_now,'idle_expired');
      else
        update public.reading_visits set state='prompt',idle_prompt_at=deadline,last_confirmed_at=p_now where id=v.id;
        perform reading_private.emit_change(p_room,'idle_prompt');
      end if;
    end if;
  end loop;
end $$;

create or replace function reading_private.snapshot(p_room uuid,p_user uuid,p_now timestamptz,p_visit_seconds numeric default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v public.reading_visits%rowtype; v_json jsonb:=null; v_seconds numeric:=0; seat_json jsonb;
begin
  select * into v from public.reading_visits where room_id=p_room and user_id=p_user and ended_at is null;
  if found then
    v_seconds:=reading_private.total_seconds(p_user,v.id);
    v_json:=jsonb_build_object('id',v.id,'epoch',v.epoch,'seq',v.seq,'seatNo',v.seat_no,'state',v.state,
      'lastActivityAt',v.last_activity_at,'idlePromptAt',v.idle_prompt_at,'seconds',v_seconds);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('seatNo',s.seat_no,'userId',v2.user_id,'nickname',p.nickname,'avatar',p.avatar,
    'state',v2.state,'leaseUntil',v2.lease_until) order by s.seat_no),'[]'::jsonb) into seat_json
    from public.room_seats s join public.reading_visits v2 on v2.id=s.visit_id join public.profiles p on p.id=v2.user_id
    where s.room_id=p_room and v2.ended_at is null and v2.lease_until>p_now;
  return jsonb_build_object('room',reading_private.room_json(p_room,p_now),'seats',seat_json,'visit',v_json,
    'serverNow',p_now,'visitSeconds',coalesce(p_visit_seconds,v_seconds));
end $$;

create or replace function public.bootstrap_profile(p_nickname text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); solo uuid; n text:=btrim(p_nickname);
begin
  if n is not null and (char_length(n)<1 or char_length(n)>24) then raise exception 'INVALID_NICKNAME'; end if;
  insert into public.profiles(id,nickname) values(u,coalesce(n,'读者'||left(replace(u::text,'-',''),8))) on conflict(id) do nothing;
  perform 1 from public.profiles where id=u for update;
  select id into solo from public.rooms where owner_id=u and capacity=1;
  if solo is null then
    insert into public.rooms(name,capacity,visibility,owner_id) values('我的安静书房',1,'private',u) returning id into solo;
    insert into public.room_seats(room_id,seat_no) values(solo,1);
  end if;
  return jsonb_build_object('profile',reading_private.profile_json(u),'soloRoomId',solo);
end $$;

create or replace function public.list_open_rooms() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); n timestamptz; r record; result jsonb;
begin
  -- Lock public rooms in UUID order. No user rows are acquired by this read path.
  for r in select id from public.rooms where visibility='public' order by id loop
    perform reading_private.maintain_room(r.id,clock_timestamp());
  end loop;
  n:=clock_timestamp();
  select coalesce(jsonb_agg(reading_private.room_json(id,n) order by created_at,id),'[]'::jsonb) into result from public.rooms where visibility='public';
  return result;
end $$;

create or replace function public.list_my_rooms() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); n timestamptz; r record; result jsonb;
begin
  perform 1 from public.profiles where id=u for update;
  if found then perform reading_private.rate_guard(u,'my_rooms',120,clock_timestamp()); end if;
  -- Ownership persists after leaving. Membership/invite credentials never imply
  -- ownership, and the personal one-seat room belongs to the bootstrap interface.
  for r in select id from public.rooms where owner_id=u and capacity=10 order by id loop
    perform reading_private.maintain_room(r.id,clock_timestamp());
  end loop;
  n:=clock_timestamp();
  select coalesce(jsonb_agg(reading_private.room_json(id,n) order by created_at,id),'[]'::jsonb) into result
    from public.rooms where owner_id=u and capacity=10;
  return result;
end $$;

create or replace function public.create_room(p_name text,p_visibility text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); r uuid; n timestamptz:=clock_timestamp();
begin
  perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
  perform reading_private.rate_guard(u,'room_edit',20,n);
  if p_name is null or char_length(btrim(p_name)) not between 1 and 40 then raise exception 'INVALID_ROOM_NAME'; end if;
  if p_visibility is null or p_visibility not in ('public','invite') then raise exception 'INVALID_VISIBILITY'; end if;
  if exists(select 1 from public.rooms where owner_id=u and capacity=10) then raise exception 'ROOM_LIMIT'; end if;
  insert into public.rooms(name,capacity,visibility,owner_id) values(btrim(p_name),10,p_visibility,u) returning id into r;
  insert into public.room_seats(room_id,seat_no) select r,generate_series(1,10);
  return reading_private.room_json(r,n);
end $$;

create or replace function public.room_snapshot(p_room_id uuid,p_invite text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); n timestamptz;
begin
  perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
  perform 1 from public.rooms where id=p_room_id for update;
  perform reading_private.authorize_room(p_room_id,p_invite);
  n:=clock_timestamp(); perform reading_private.rate_guard(u,'snapshot',120,n);
  perform reading_private.maintain_room(p_room_id,n);
  return reading_private.snapshot(p_room_id,u,n);
end $$;

create or replace function public.join_session(p_room_id uuid,p_client_id uuid,p_invite text default null,p_takeover boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); n timestamptz; v public.reading_visits%rowtype; s integer; previous uuid;
begin
  if p_client_id is null or p_takeover is null then raise exception 'INVALID_REQUEST'; end if;
  perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
  select room_id into previous from public.reading_visits where user_id=u and ended_at is null;
  -- A switch locks both involved rooms in a stable order, never opposite directions.
  perform 1 from public.rooms where id in (p_room_id,previous) order by id for update;
  perform reading_private.authorize_room(p_room_id,p_invite);
  n:=clock_timestamp(); perform reading_private.rate_guard(u,'join',60,n);
  if previous is not null then perform reading_private.maintain_room(previous,n); end if;
  perform reading_private.maintain_room(p_room_id,n);
  select * into v from public.reading_visits where user_id=u and ended_at is null for update;
  if found then
    if v.room_id=p_room_id and v.client_id=p_client_id then
      -- Reconnection renews the lease but drops every unconfirmed network gap.
      update public.reading_visits set lease_until=n+interval '45 seconds',last_confirmed_at=n where id=v.id;
      return reading_private.snapshot(p_room_id,u,n);
    end if;
    if not p_takeover then raise exception 'ACTIVE_VISIT_EXISTS'; end if;
    if v.room_id=p_room_id then
      update public.reading_visits set client_id=p_client_id,epoch=gen_random_uuid(),seq=0,last_confirmed_at=n,lease_until=n+interval '45 seconds' where id=v.id;
      perform reading_private.emit_change(p_room_id,'takeover');
      return reading_private.snapshot(p_room_id,u,n);
    end if;
    -- Validate destination capacity before ending the current visit: failure leaves it intact.
  end if;
  select seat_no into s from public.room_seats where room_id=p_room_id and visit_id is null order by seat_no limit 1 for update;
  if s is null then raise exception 'ROOM_FULL'; end if;
  if v.id is not null and v.ended_at is null then perform reading_private.end_visit(v.id,n,'takeover'); end if;
  insert into public.reading_visits(user_id,room_id,seat_no,client_id,started_at,last_confirmed_at,last_activity_at,lease_until)
    values(u,p_room_id,s,p_client_id,n,n,n,n+interval '45 seconds') returning * into v;
  update public.room_seats set visit_id=v.id where room_id=p_room_id and seat_no=s;
  perform reading_private.emit_change(p_room_id,'joined');
  return reading_private.snapshot(p_room_id,u,n);
end $$;

create or replace function public.reading_command(p_visit_id uuid,p_epoch uuid,p_seq integer,p_action text,p_seat_no integer default null,p_activity boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); n timestamptz; v public.reading_visits%rowtype; receipt reading_private.command_receipts%rowtype;
  result jsonb; credit_end timestamptz; new_state text; target uuid; permitted boolean;
begin
  if p_seq is null or p_seq<1 or p_epoch is null or p_action is null or p_activity is null then raise exception 'INVALID_REQUEST'; end if;
  if p_action not in ('heartbeat','rest','resume','confirm','move','leave') then raise exception 'INVALID_ACTION'; end if;
  perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
  select * into v from public.reading_visits where id=p_visit_id;
  if not found then raise exception 'VISIT_ENDED'; end if;
  if v.user_id<>u then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.rooms where id=v.room_id for update;
  select * into v from public.reading_visits where id=p_visit_id for update;
  if v.epoch<>p_epoch then raise exception 'STALE_EPOCH'; end if;
  permitted:=reading_private.can_read_room(v.room_id);
  if not permitted and p_action<>'leave' then raise exception 'INVITE_INVALID'; end if;
  select * into receipt from reading_private.command_receipts where visit_id=v.id and epoch=p_epoch and seq=p_seq;
  if found then
    if receipt.action<>p_action or receipt.seat_no is distinct from p_seat_no or receipt.activity<>p_activity then raise exception 'SEQ_CONFLICT'; end if;
    if not permitted then
      return receipt.response||jsonb_build_object('room',jsonb_build_object('id',v.room_id,'name','','capacity',10,'visibility','invite','ownerId',null,'occupied',0),
        'seats','[]'::jsonb,'visit',null);
    end if;
    return receipt.response;
  end if;
  if v.ended_at is not null then raise exception 'VISIT_ENDED'; end if;
  if p_seq<=v.seq then raise exception 'STALE_SEQ'; end if;
  if p_seq<>v.seq+1 then raise exception 'SEQ_GAP'; end if;
  n:=clock_timestamp();
  perform reading_private.rate_guard(u,'command',120,n);
  -- Revoked readers can always release their own seat, but cannot see the private room again.
  if p_action='move' then
    if p_seat_no is null or not exists(select 1 from public.room_seats where room_id=v.room_id and seat_no=p_seat_no) then raise exception 'INVALID_SEAT'; end if;
    select visit_id into target from public.room_seats where room_id=v.room_id and seat_no=p_seat_no;
    if target is not null and target<>v.id then
      -- Expired seats are cleaned before the final check below.
      perform reading_private.maintain_room(v.room_id,n);
      select visit_id into target from public.room_seats where room_id=v.room_id and seat_no=p_seat_no;
      if target is not null and target<>v.id then raise exception 'SEAT_TAKEN'; end if;
    end if;
  elsif p_seat_no is not null then raise exception 'INVALID_REQUEST'; end if;
  -- Settle only confirmed, live, seated intervals; no 45-second lease backfill.
  if permitted and v.state='reading' and v.lease_until>n and n-v.last_confirmed_at<=interval '20 seconds'
      and exists(select 1 from public.room_seats where visit_id=v.id and room_id=v.room_id and seat_no=v.seat_no) then
    credit_end:=least(n,v.last_activity_at+interval '2 hours');
    perform reading_private.credit_interval(v.id,p_seq,v.last_confirmed_at,credit_end);
  end if;
  perform reading_private.maintain_room(v.room_id,n);
  select * into v from public.reading_visits where id=p_visit_id;
  if v.ended_at is null then
    if p_action='leave' then perform reading_private.end_visit(v.id,n,'left');
    elsif p_action='move' then
      if v.seat_no<>p_seat_no then
        update public.room_seats set visit_id=null where visit_id=v.id;
        update public.room_seats set visit_id=v.id where room_id=v.room_id and seat_no=p_seat_no;
        update public.reading_visits set seat_no=p_seat_no where id=v.id;
        perform reading_private.emit_change(v.room_id,'moved');
      end if;
    elsif p_action='rest' and v.state<>'prompt' then
      if v.state<>'resting' then
        update public.reading_visits set state='resting',resting_at=n where id=v.id;
        perform reading_private.emit_change(v.room_id,'resting');
      end if;
    elsif p_action='confirm' or (p_action='resume' and v.state<>'prompt') then
      if v.state<>'reading' then
        update public.reading_visits set state='reading',resting_at=null,idle_prompt_at=null,last_activity_at=n where id=v.id;
        perform reading_private.emit_change(v.room_id,'reading');
      end if;
    end if;
  end if;
  update public.reading_visits set seq=p_seq,last_confirmed_at=n,
    lease_until=case when ended_at is null then n+interval '45 seconds' else lease_until end,
    last_activity_at=case when ended_at is null and state='reading' and (p_activity or p_action in ('resume','confirm','move')) then n else last_activity_at end
    where id=v.id;
  if permitted then result:=reading_private.snapshot(v.room_id,u,n,reading_private.total_seconds(u,v.id));
  else
    -- A minimal leave acknowledgement reveals no other reader or private configuration.
    result:=jsonb_build_object('room',jsonb_build_object('id',v.room_id,'name','','capacity',10,'visibility','invite','ownerId',null,'occupied',0),
      'seats','[]'::jsonb,'visit',null,'serverNow',n,'visitSeconds',reading_private.total_seconds(u,v.id));
  end if;
  insert into reading_private.command_receipts(visit_id,epoch,seq,action,seat_no,activity,response) values(v.id,p_epoch,p_seq,p_action,p_seat_no,p_activity,result);
  return result;
end $$;

create or replace function public.update_profile(p_nickname text,p_avatar text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); r uuid; changed boolean;
begin
  if p_nickname is null or char_length(btrim(p_nickname)) not between 1 and 24 then raise exception 'INVALID_NICKNAME'; end if;
  if p_avatar is null or p_avatar not in ('fox','bear') then raise exception 'INVALID_AVATAR'; end if;
  perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
  perform reading_private.rate_guard(u,'profile',20,clock_timestamp());
  select nickname<>btrim(p_nickname) or avatar<>p_avatar into changed from public.profiles where id=u;
  update public.profiles set nickname=btrim(p_nickname),avatar=p_avatar where id=u;
  if changed then
    select room_id into r from public.reading_visits where user_id=u and ended_at is null;
    if r is not null then perform 1 from public.rooms where id=r for update; perform reading_private.emit_change(r,'profile_changed'); end if;
  end if;
  return reading_private.profile_json(u);
end $$;

create or replace function public.reading_summary() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); result jsonb;
begin
  select jsonb_build_object('totalSeconds',coalesce(sum(seconds),0),
    'todaySeconds',coalesce(sum(seconds) filter(where reading_day=(clock_timestamp() at time zone 'Asia/Shanghai')::date),0),
    'days',coalesce((select jsonb_agg(jsonb_build_object('day',d.reading_day,'seconds',d.seconds) order by d.reading_day desc)
      from (select reading_day,sum(seconds) as seconds from public.reading_segments where user_id=u group by reading_day) d),'[]'::jsonb))
  into result from public.reading_segments where user_id=u;
  return result;
end $$;

create or replace function public.rotate_invite(p_room_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); r public.rooms%rowtype; token text; version uuid:=gen_random_uuid();
begin
  perform 1 from public.profiles where id=u for update;
  select * into r from public.rooms where id=p_room_id for update;
  if not found or r.owner_id is distinct from u or r.capacity<>10 then raise exception 'FORBIDDEN'; end if;
  perform reading_private.rate_guard(u,'room_edit',20,clock_timestamp());
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  update public.rooms set invite_version=version where id=r.id;
  insert into reading_private.invitations(room_id,token_hash,version) values(r.id,encode(sha256(convert_to(token,'UTF8')),'hex'),version)
    on conflict(room_id) do update set token_hash=excluded.token_hash,version=excluded.version,created_at=clock_timestamp();
  delete from reading_private.room_members where room_id=r.id;
  perform reading_private.emit_change(r.id,'invite_rotated');
  return token;
end $$;
create or replace function public.revoke_invite(p_room_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); r public.rooms%rowtype;
begin
  perform 1 from public.profiles where id=u for update;
  select * into r from public.rooms where id=p_room_id for update;
  if not found or r.owner_id is distinct from u or r.capacity<>10 then raise exception 'FORBIDDEN'; end if;
  perform reading_private.rate_guard(u,'room_edit',20,clock_timestamp());
  update public.rooms set invite_version=gen_random_uuid() where id=r.id;
  delete from reading_private.invitations where room_id=r.id;
  delete from reading_private.room_members where room_id=r.id;
  perform reading_private.emit_change(r.id,'invite_revoked');
end $$;
create or replace function public.set_room_visibility(p_room_id uuid,p_visibility text,p_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); r public.rooms%rowtype; n timestamptz:=clock_timestamp();
begin
  if p_visibility is null or p_visibility not in ('public','invite') then raise exception 'INVALID_VISIBILITY'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 40 then raise exception 'INVALID_ROOM_NAME'; end if;
  perform 1 from public.profiles where id=u for update;
  select * into r from public.rooms where id=p_room_id for update;
  if not found or r.owner_id is distinct from u or r.capacity<>10 then raise exception 'FORBIDDEN'; end if;
  perform reading_private.rate_guard(u,'room_edit',20,n);
  update public.rooms set visibility=p_visibility,name=btrim(p_name),
    invite_version=case when visibility<>p_visibility then gen_random_uuid() else invite_version end where id=r.id;
  if r.visibility<>p_visibility then
    delete from reading_private.invitations where room_id=r.id;
    delete from reading_private.room_members where room_id=r.id;
  end if;
  perform reading_private.maintain_room(r.id,n);
  perform reading_private.emit_change(r.id,'room_changed');
  return reading_private.room_json(r.id,n);
end $$;

create or replace function public.service_ready() returns boolean language sql stable set search_path='' as $$ select true $$;

create or replace function public.page_turn(p_visit_id uuid,p_epoch uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); v public.reading_visits%rowtype; n timestamptz; previous timestamptz;
begin
  perform 1 from public.profiles where id=u for update;
  select * into v from public.reading_visits where id=p_visit_id;
  if not found then raise exception 'VISIT_ENDED'; end if;
  if v.user_id<>u then raise exception 'FORBIDDEN'; end if;
  perform 1 from public.rooms where id=v.room_id for update;
  n:=clock_timestamp();
  select * into v from public.reading_visits where id=p_visit_id for update;
  if p_epoch is null or v.epoch<>p_epoch then raise exception 'STALE_EPOCH'; end if;
  if not reading_private.can_read_room(v.room_id) then raise exception 'INVITE_INVALID'; end if;
  perform reading_private.maintain_room(v.room_id,n);
  if not reading_private.can_publish('room:'||v.room_id::text) then raise exception 'VISIT_ENDED'; end if;
  select window_at into previous from reading_private.rate_limits where user_id=u and action='page_turn' for update;
  if previous is not null and n-previous<interval '10 seconds' then raise exception 'RATE_LIMITED'; end if;
  insert into reading_private.rate_limits(user_id,action,window_at,requests) values(u,'page_turn',n,1)
    on conflict(user_id,action) do update set window_at=excluded.window_at,requests=1;
  perform realtime.send('{}'::jsonb,'page_turn','room:'||v.room_id::text,true);
end $$;

create or replace function reading_private.can_publish(p_topic text) returns boolean
language sql volatile security definer set search_path='' as $$
  select exists(select 1 from public.reading_visits v join public.room_seats s on s.visit_id=v.id
    where v.user_id=auth.uid() and 'room:'||v.room_id::text=p_topic and v.ended_at is null and v.lease_until>clock_timestamp()
      and v.state='reading' and v.last_activity_at+interval '2 hours'>clock_timestamp()
      and reading_private.can_read_room(v.room_id))
$$;
create or replace function reading_private.can_read_topic(p_topic text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.rooms r where 'room:'||r.id::text=p_topic and reading_private.can_read_room(r.id))
$$;

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_seats enable row level security;
alter table public.reading_visits enable row level security;
alter table public.reading_segments enable row level security;
drop policy if exists profiles_own_read on public.profiles;
create policy profiles_own_read on public.profiles for select to authenticated using(id=auth.uid());
drop policy if exists rooms_authorized_read on public.rooms;
create policy rooms_authorized_read on public.rooms for select to authenticated using(reading_private.can_read_room(id));
drop policy if exists seats_authorized_read on public.room_seats;
create policy seats_authorized_read on public.room_seats for select to authenticated using(reading_private.can_read_room(room_id));
drop policy if exists visits_own_read on public.reading_visits;
create policy visits_own_read on public.reading_visits for select to authenticated using(user_id=auth.uid());
drop policy if exists segments_own_read on public.reading_segments;
create policy segments_own_read on public.reading_segments for select to authenticated using(user_id=auth.uid());
drop policy if exists quiet_room_receive on realtime.messages;
create policy quiet_room_receive on realtime.messages for select to authenticated using(
  extension in ('broadcast','presence') and reading_private.can_read_topic(topic));
drop policy if exists quiet_room_send on realtime.messages;
create policy quiet_room_send on realtime.messages for insert to authenticated with check(
  -- Broadcast permission is cached at channel join, so event/payload restrictions
  -- in INSERT RLS would not enforce individual WebSocket sends. Only the page_turn
  -- RPC can send Broadcast. Presence remains an unauthoritative connection hint.
  extension='presence' and reading_private.can_read_topic(topic));

revoke all on public.profiles,public.rooms,public.room_seats,public.reading_visits,public.reading_segments from public,anon,authenticated;
grant select on public.profiles,public.rooms,public.room_seats,public.reading_visits,public.reading_segments to authenticated;
revoke all on all tables in schema reading_private from public,anon,authenticated;
revoke all on all functions in schema reading_private from public,anon,authenticated;
grant usage on schema reading_private to authenticated;
grant execute on function reading_private.can_read_room(uuid),reading_private.can_publish(text),reading_private.can_read_topic(text) to authenticated;
revoke all on function public.bootstrap_profile(text),public.list_open_rooms(),public.list_my_rooms(),public.create_room(text,text),public.room_snapshot(uuid,text),
  public.join_session(uuid,uuid,text,boolean),public.reading_command(uuid,uuid,integer,text,integer,boolean),public.update_profile(text,text),
  public.reading_summary(),public.rotate_invite(uuid),public.revoke_invite(uuid),public.set_room_visibility(uuid,text,text),public.page_turn(uuid,uuid),public.service_ready() from public,anon,authenticated;
grant execute on function public.bootstrap_profile(text),public.list_open_rooms(),public.list_my_rooms(),public.create_room(text,text),public.room_snapshot(uuid,text),
  public.join_session(uuid,uuid,text,boolean),public.reading_command(uuid,uuid,integer,text,integer,boolean),public.update_profile(text,text),
  public.reading_summary(),public.rotate_invite(uuid),public.revoke_invite(uuid),public.set_room_visibility(uuid,text,text),public.page_turn(uuid,uuid) to authenticated;
grant execute on function public.service_ready() to anon,authenticated;
commit;
