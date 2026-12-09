-- Apply after 202609290001_reading.sql as the Supabase migration owner.
-- Additive, replay-safe; no existing identities or reading records are removed.
begin;
create table if not exists public.books (
 id uuid primary key default gen_random_uuid(), title text not null check(char_length(title) between 1 and 120),
 author text not null check(char_length(author) between 1 and 100), identity_key text not null unique,
 created_at timestamptz not null default clock_timestamp()
);
alter table public.reading_visits add column if not exists book_id uuid references public.books(id);
create index if not exists visits_user_book on public.reading_visits(user_id,book_id);
create table if not exists public.reading_notes (
 visit_id uuid primary key references public.reading_visits(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 body text not null check(char_length(btrim(body)) between 1 and 6000),
 updated_at timestamptz not null default clock_timestamp()
);
create table if not exists public.book_ambers (
 user_id uuid not null references public.profiles(id) on delete cascade,
 book_id uuid not null references public.books(id), created_at timestamptz not null default clock_timestamp(),
 primary key(user_id,book_id)
);
create table if not exists reading_private.finish_receipts (
 visit_id uuid not null references public.reading_visits(id) on delete cascade, epoch uuid not null, seq integer not null,
 body text not null, activity boolean not null, response jsonb not null, primary key(visit_id,epoch,seq)
);
create table if not exists reading_private.discussion_aliases (
 user_id uuid not null references public.profiles(id) on delete cascade, book_id uuid not null references public.books(id),
 alias text not null default ('匿名读者 '||left(replace(gen_random_uuid()::text,'-',''),8)), primary key(user_id,book_id)
);
create table if not exists reading_private.discussion_posts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
 book_id uuid not null references public.books(id), slot integer not null check(slot between 1 and 4),
 kind text not null check(kind in ('summary','reflection')), body text not null check(char_length(btrim(body)) between 1 and 6000),
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 withdrawn boolean not null default false, unique(user_id,book_id,slot),
 check((slot<=3 and kind='summary') or (slot=4 and kind='reflection'))
);
create index if not exists discussion_book_created on reading_private.discussion_posts(book_id,created_at desc,id);
alter table reading_private.discussion_posts add column if not exists request_id uuid;
create unique index if not exists discussion_request_unique on reading_private.discussion_posts(user_id,request_id) where request_id is not null;

create or replace function reading_private.book_json(p_id uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',id,'title',title,'author',author) from public.books where id=p_id
$$;
create or replace function reading_private.immutable_book() returns trigger language plpgsql set search_path='' as $$
begin
 if old.book_id is not null and new.book_id is distinct from old.book_id then raise exception 'BOOK_MISMATCH'; end if;
 return new;
end $$;
drop trigger if exists visit_book_immutable on public.reading_visits;
create trigger visit_book_immutable before update of book_id on public.reading_visits for each row execute function reading_private.immutable_book();

create or replace function public.catalog_books(p_query text default '',p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); result jsonb;
begin
 if char_length(coalesce(p_query,''))>120 or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'INVALID_INPUT'; end if;
 select coalesce(jsonb_agg(reading_private.book_json(id)),'[]'::jsonb) into result from
 (select id from public.books where position(lower(btrim(coalesce(p_query,''))) in lower(title||' '||author))>0 order by title,author,id limit 30 offset p_offset) b;
 return result;
end $$;
create or replace function public.add_book(p_title text,p_author text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); t text:=btrim(p_title); a text:=btrim(p_author); k text; b uuid;
begin
 if t is null or a is null or char_length(t) not between 1 and 120 or char_length(a) not between 1 and 100 then raise exception 'INVALID_BOOK'; end if;
 perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
 perform reading_private.rate_guard(u,'add_book',30,clock_timestamp());
 k:=jsonb_build_array(regexp_replace(lower(t),'\s+','','g'),regexp_replace(lower(a),'\s+','','g'))::text;
 insert into public.books(title,author,identity_key) values(t,a,k) on conflict(identity_key) do nothing returning id into b;
 if b is null then select id into b from public.books where identity_key=k; end if;
 return reading_private.book_json(b);
end $$;
create or replace function public.join_book_session(p_room_id uuid,p_client_id uuid,p_book_id uuid default null,p_invite text default null,p_takeover boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); active public.reading_visits%rowtype; result jsonb; b uuid;
begin
 perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
 select * into active from public.reading_visits where user_id=u and ended_at is null;
 perform 1 from public.rooms where id in(p_room_id,active.room_id) order by id for update;
 if active.id is not null then perform reading_private.maintain_room(active.room_id,clock_timestamp()); end if;
 select * into active from public.reading_visits where user_id=u and ended_at is null;
 b:=coalesce(p_book_id,active.book_id);
 if b is null and (active.id is null or active.room_id<>p_room_id) then raise exception 'BOOK_REQUIRED'; end if;
 if b is not null and not exists(select 1 from public.books where id=b) then raise exception 'INVALID_BOOK'; end if;
 if active.id is not null and p_book_id is not null and p_book_id is distinct from active.book_id then raise exception 'BOOK_MISMATCH'; end if;
 result:=public.join_session(p_room_id,p_client_id,p_invite,p_takeover);
 if (result#>>'{visit,id}')::uuid is distinct from active.id then
  if b is null then raise exception 'BOOK_REQUIRED'; end if;
  update public.reading_visits set book_id=b where id=(result#>>'{visit,id}')::uuid;
 end if;
 select book_id into b from public.reading_visits where id=(result#>>'{visit,id}')::uuid;
 return result||jsonb_build_object('book',reading_private.book_json(b));
end $$;
create or replace function public.book_room_snapshot(p_room_id uuid,p_invite text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); result jsonb; b uuid;
begin
 result:=public.room_snapshot(p_room_id,p_invite);
 select book_id into b from public.reading_visits where id=(result#>>'{visit,id}')::uuid;
 return result||jsonb_build_object('book',reading_private.book_json(b));
end $$;
create or replace function reading_private.reconcile_ambers(p_user uuid) returns void
language sql security definer set search_path='' as $$
 insert into public.book_ambers(user_id,book_id)
 select p_user,v.book_id from public.reading_visits v join public.reading_segments s on s.visit_id=v.id
 where v.user_id=p_user and v.book_id is not null group by v.book_id having sum(s.seconds)>=18000
 on conflict(user_id,book_id) do nothing
$$;
create or replace function public.my_book_shelf() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); result jsonb;
begin
 perform 1 from public.profiles where id=u for update;
 perform reading_private.reconcile_ambers(u);
 select coalesce(jsonb_agg(jsonb_build_object('book',reading_private.book_json(q.book_id),'seconds',q.seconds,'amberCreatedAt',a.created_at) order by q.latest desc),'[]'::jsonb) into result
 from (select v.book_id,coalesce(sum(s.seconds),0) seconds,max(v.started_at) latest from public.reading_visits v left join public.reading_segments s on s.visit_id=v.id where v.user_id=u and v.book_id is not null group by v.book_id) q
 left join public.book_ambers a on a.user_id=u and a.book_id=q.book_id;
 return result;
end $$;
create or replace function public.save_reading_note(p_visit_id uuid,p_body text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); v public.reading_visits%rowtype; text_body text:=btrim(p_body);
begin
 if text_body is null or char_length(text_body) not between 1 and 6000 then raise exception 'NOTE_REQUIRED'; end if;
 perform 1 from public.profiles where id=u for update;
 select * into v from public.reading_visits where id=p_visit_id;
 if not found or v.user_id<>u then raise exception 'FORBIDDEN'; end if;
 if v.ended_at is null then raise exception 'VISIT_STILL_ACTIVE'; end if;
 insert into public.reading_notes(visit_id,user_id,body) values(v.id,u,text_body) on conflict(visit_id) do update set body=excluded.body,updated_at=clock_timestamp();
end $$;
create or replace function public.finish_book_session(p_visit_id uuid,p_epoch uuid,p_seq integer,p_body text,p_activity boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); v public.reading_visits%rowtype; r reading_private.finish_receipts%rowtype; result jsonb; text_body text:=btrim(p_body);
begin
 if text_body is null or char_length(text_body) not between 1 and 6000 then raise exception 'NOTE_REQUIRED'; end if;
 if p_epoch is null or p_seq is null or p_seq<1 or p_activity is null then raise exception 'INVALID_REQUEST'; end if;
 perform 1 from public.profiles where id=u for update;
 select * into v from public.reading_visits where id=p_visit_id;
 if not found or v.user_id<>u then raise exception 'FORBIDDEN'; end if;
 if v.epoch<>p_epoch then raise exception 'STALE_EPOCH'; end if;
 select * into r from reading_private.finish_receipts where visit_id=v.id and epoch=p_epoch and seq=p_seq;
 if found then
  if r.body<>text_body or r.activity<>p_activity then raise exception 'SEQ_CONFLICT'; end if;
  if not reading_private.can_read_room(v.room_id) then
   return jsonb_set(jsonb_set(r.response,'{room}',jsonb_build_object('id',v.room_id,'name','','capacity',10,'visibility','invite','ownerId',null,'occupied',0)),'{seats}','[]'::jsonb);
  end if;
  return r.response;
 end if;
 if v.ended_at is null then result:=public.reading_command(p_visit_id,p_epoch,p_seq,'leave',null,p_activity);
 else
  result:=jsonb_build_object('room',jsonb_build_object('id',v.room_id,'name','','capacity',10,'visibility','invite','ownerId',null,'occupied',0),'seats','[]'::jsonb,'visit',null,'serverNow',clock_timestamp(),'visitSeconds',reading_private.total_seconds(u,v.id));
 end if;
 perform public.save_reading_note(v.id,text_body);
 perform reading_private.reconcile_ambers(u);
 insert into reading_private.finish_receipts(visit_id,epoch,seq,body,activity,response) values(v.id,p_epoch,p_seq,text_body,p_activity,result);
 return result;
end $$;
create or replace function public.my_reading_history(p_book_id uuid default null,p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); result jsonb;
begin
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'INVALID_INPUT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'book',reading_private.book_json(q.book_id),'startedAt',q.started_at,'endedAt',q.ended_at,'seconds',reading_private.total_seconds(u,q.id),'note',n.body) order by q.started_at desc,q.id),'[]'::jsonb) into result
 from (select * from public.reading_visits where user_id=u and ended_at is not null and (p_book_id is null or book_id=p_book_id) order by started_at desc,id limit 30 offset p_offset) q
 left join public.reading_notes n on n.visit_id=q.id;
 return result;
end $$;
create or replace function reading_private.post_json(p_id uuid,p_user uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'body',p.body,'kind',p.kind,'createdAt',p.created_at,'updatedAt',p.updated_at,'alias',a.alias,'mine',p.user_id=p_user,'withdrawn',p.withdrawn)
 from reading_private.discussion_posts p join reading_private.discussion_aliases a using(user_id,book_id) where p.id=p_id
$$;
create or replace function public.discussion_list(p_book_id uuid,p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); posts jsonb; used integer; reflected boolean;
begin
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'INVALID_INPUT'; end if;
 if not exists(select 1 from public.books where id=p_book_id) then raise exception 'INVALID_BOOK'; end if;
 select coalesce(jsonb_agg(reading_private.post_json(id,u)),'[]'::jsonb) into posts from
 (select id from reading_private.discussion_posts where book_id=p_book_id and (not withdrawn or user_id=u) order by created_at desc,id limit 30 offset p_offset) q;
 select count(*) filter(where slot<=3)::integer,coalesce(bool_or(slot=4),false) into used,reflected from reading_private.discussion_posts where user_id=u and book_id=p_book_id;
 return jsonb_build_object('posts',posts,'usage',jsonb_build_object('summaries',used,'reflection',reflected));
end $$;
drop function if exists public.publish_summary(uuid,text,text);
create or replace function public.publish_summary(p_book_id uuid,p_body text,p_kind text default 'summary',p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); used integer; s integer; p uuid; prior reading_private.discussion_posts%rowtype; text_body text:=btrim(p_body);
begin
 if text_body is null or char_length(text_body) not between 1 and 6000 or p_kind is null or p_kind not in ('summary','reflection') then raise exception 'INVALID_INPUT'; end if;
 perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
 if p_request_id is not null then
  select * into prior from reading_private.discussion_posts where user_id=u and request_id=p_request_id;
  if found then
   if prior.book_id<>p_book_id or prior.kind<>p_kind or prior.body<>text_body then raise exception 'SEQ_CONFLICT'; end if;
   return reading_private.post_json(prior.id,u);
  end if;
 end if;
 if not exists(select 1 from public.books where id=p_book_id) then raise exception 'INVALID_BOOK'; end if;
 select count(*) into used from reading_private.discussion_posts where user_id=u and book_id=p_book_id and slot<=3;
 if p_kind='summary' then if used>=3 then raise exception 'SUMMARY_LIMIT'; end if; s:=used+1;
 else
  if used<3 then raise exception 'REFLECTION_NOT_READY'; end if; s:=4;
  if exists(select 1 from reading_private.discussion_posts where user_id=u and book_id=p_book_id and slot=4) then raise exception 'SUMMARY_LIMIT'; end if;
 end if;
 perform reading_private.rate_guard(u,'publish_summary',20,clock_timestamp());
 insert into reading_private.discussion_aliases(user_id,book_id) values(u,p_book_id) on conflict do nothing;
 insert into reading_private.discussion_posts(user_id,book_id,slot,kind,body,request_id) values(u,p_book_id,s,p_kind,text_body,p_request_id) returning id into p;
 return reading_private.post_json(p,u);
end $$;
create or replace function public.edit_summary(p_post_id uuid,p_body text,p_withdraw boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); text_body text:=btrim(p_body);
begin
 if text_body is null or char_length(text_body) not between 1 and 6000 or p_withdraw is null then raise exception 'INVALID_INPUT'; end if;
 perform 1 from public.profiles where id=u for update;
 update reading_private.discussion_posts set body=text_body,withdrawn=p_withdraw,updated_at=clock_timestamp() where id=p_post_id and user_id=u;
 if not found then raise exception 'FORBIDDEN'; end if;
 return reading_private.post_json(p_post_id,u);
end $$;
create or replace function public.books_service_ready() returns boolean language sql stable set search_path='' as $$ select true $$;

alter table public.books enable row level security;
alter table public.reading_notes enable row level security;
alter table public.book_ambers enable row level security;
drop policy if exists books_read on public.books;
create policy books_read on public.books for select to authenticated using(true);
drop policy if exists notes_own on public.reading_notes;
create policy notes_own on public.reading_notes for select to authenticated using(user_id=auth.uid());
drop policy if exists ambers_own on public.book_ambers;
create policy ambers_own on public.book_ambers for select to authenticated using(user_id=auth.uid());
revoke all on public.books,public.reading_notes,public.book_ambers from public,anon,authenticated;
grant select on public.books,public.reading_notes,public.book_ambers to authenticated;
revoke all on reading_private.finish_receipts,reading_private.discussion_posts,reading_private.discussion_aliases from public,anon,authenticated;
revoke all on function reading_private.book_json(uuid),reading_private.immutable_book(),reading_private.reconcile_ambers(uuid),reading_private.post_json(uuid,uuid) from public,anon,authenticated;
revoke all on function public.catalog_books(text,integer),public.add_book(text,text),public.join_book_session(uuid,uuid,uuid,text,boolean),public.book_room_snapshot(uuid,text),public.my_book_shelf(),public.save_reading_note(uuid,text),public.finish_book_session(uuid,uuid,integer,text,boolean),public.my_reading_history(uuid,integer),public.discussion_list(uuid,integer),public.publish_summary(uuid,text,text,uuid),public.edit_summary(uuid,text,boolean),public.books_service_ready() from public,anon,authenticated;
grant execute on function public.catalog_books(text,integer),public.add_book(text,text),public.join_book_session(uuid,uuid,uuid,text,boolean),public.book_room_snapshot(uuid,text),public.my_book_shelf(),public.save_reading_note(uuid,text),public.finish_book_session(uuid,uuid,integer,text,boolean),public.my_reading_history(uuid,integer),public.discussion_list(uuid,integer),public.publish_summary(uuid,text,text,uuid),public.edit_summary(uuid,text,boolean) to authenticated;
grant execute on function public.books_service_ready() to anon,authenticated;
commit;
