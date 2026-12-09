-- Apply after 001 through 004. New private notes are optional fifty-character
-- one-lines. Existing longer notes/finish receipts are retained without truncation.
begin;

create or replace function public.save_reading_note(p_visit_id uuid,p_body text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); v public.reading_visits%rowtype; text_body text:=btrim(p_body);
begin
 if text_body is null or text_body ~ '^[[:space:]]*$' then raise exception 'NOTE_REQUIRED'; end if;
 if char_length(text_body)>50 then raise exception 'NOTE_TOO_LONG'; end if;
 perform 1 from public.profiles where id=u for update;
 select * into v from public.reading_visits where id=p_visit_id;
 if not found or v.user_id<>u then raise exception 'FORBIDDEN'; end if;
 if v.ended_at is null then raise exception 'VISIT_STILL_ACTIVE'; end if;
 insert into public.reading_notes(visit_id,user_id,body) values(v.id,u,text_body)
 on conflict(visit_id) do update set body=excluded.body,updated_at=clock_timestamp();
end $$;

create or replace function public.finish_book_session(p_visit_id uuid,p_epoch uuid,p_seq integer,p_body text,p_activity boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); v public.reading_visits%rowtype; r reading_private.finish_receipts%rowtype; result jsonb; text_body text:=coalesce(btrim(p_body),'');
begin
 if char_length(text_body)>6000 then raise exception 'NOTE_TOO_LONG'; end if;
 if text_body ~ '^[[:space:]]*$' then text_body:=''; end if;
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
 if char_length(text_body)>50 then raise exception 'NOTE_TOO_LONG'; end if;
 if v.ended_at is null then result:=public.reading_command(p_visit_id,p_epoch,p_seq,'leave',null,p_activity);
 else
  result:=jsonb_build_object('room',jsonb_build_object('id',v.room_id,'name','','capacity',10,'visibility','invite','ownerId',null,'occupied',0),'seats','[]'::jsonb,'visit',null,'serverNow',clock_timestamp(),'visitSeconds',reading_private.total_seconds(u,v.id));
 end if;
 if text_body<>'' then perform public.save_reading_note(v.id,text_body); end if;
 perform reading_private.reconcile_ambers(u);
 insert into reading_private.finish_receipts(visit_id,epoch,seq,body,activity,response) values(v.id,p_epoch,p_seq,text_body,p_activity,result);
 return result;
end $$;

create or replace function public.delete_reading_note(p_visit_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); v public.reading_visits%rowtype;
begin
 perform 1 from public.profiles where id=u for update;
 select * into v from public.reading_visits where id=p_visit_id;
 if not found or v.user_id<>u then raise exception 'FORBIDDEN'; end if;
 if v.ended_at is null then raise exception 'VISIT_STILL_ACTIVE'; end if;
 delete from public.reading_notes where visit_id=v.id and user_id=u;
end $$;

create or replace function public.my_reading_one_lines(p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); result jsonb;
begin
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'INVALID_INPUT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'book',reading_private.book_json(q.book_id),'startedAt',q.started_at,'endedAt',q.ended_at,'seconds',reading_private.total_seconds(u,q.id),'note',q.body) order by q.started_at desc,q.id),'[]'::jsonb) into result
 from (select v.*,n.body from public.reading_visits v join public.reading_notes n on n.visit_id=v.id and n.user_id=u
  where v.user_id=u and v.ended_at is not null order by v.started_at desc,v.id limit 30 offset p_offset) q;
 return result;
end $$;

alter table reading_private.discussion_posts add column if not exists excerpt text
 check(excerpt is null or char_length(excerpt) between 1 and 200);
create or replace function reading_private.discussion_excerpt(p_body text) returns text
language sql immutable set search_path='' as $$
 select coalesce(nullif(left(btrim(regexp_replace(p_body,'[[:space:]]+',' ','g')),200),''),'阅读体会')
$$;
-- Legacy posts receive a preview until their author writes an explicit introduction.
update reading_private.discussion_posts set excerpt=reading_private.discussion_excerpt(body) where excerpt is null;

create or replace function reading_private.post_json(p_id uuid,p_user uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'body',p.body,'excerpt',coalesce(p.excerpt,reading_private.discussion_excerpt(p.body)),'kind',p.kind,'createdAt',p.created_at,'updatedAt',p.updated_at,'alias',a.alias,'anonymousId',a.anonymous_id,'mine',p.user_id=p_user,'withdrawn',p.withdrawn)
 from reading_private.discussion_posts p join reading_private.discussion_aliases a using(user_id,book_id) where p.id=p_id
$$;

-- Trailing optional parameters preserve older clients; drop the previous
-- signatures to avoid ambiguous PostgREST overloads.
drop function if exists public.publish_summary(uuid,text,text,uuid);
create or replace function public.publish_summary(p_book_id uuid,p_body text,p_kind text default 'summary',p_request_id uuid default null,p_excerpt text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); used integer; s integer; p uuid; prior reading_private.discussion_posts%rowtype; text_body text:=btrim(p_body); text_excerpt text;
begin
 if text_body is null or text_body ~ '^[[:space:]]*$' or char_length(text_body) not between 1 and 6000 or p_kind is null or p_kind not in ('summary','reflection') then raise exception 'INVALID_INPUT'; end if;
 text_excerpt:=case when p_excerpt is null then reading_private.discussion_excerpt(text_body) else btrim(regexp_replace(p_excerpt,'[[:space:]]+',' ','g')) end;
 if char_length(text_excerpt) not between 1 and 200 then raise exception 'INVALID_EXCERPT'; end if;
 perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
 if p_request_id is not null then
  select * into prior from reading_private.discussion_posts where user_id=u and request_id=p_request_id;
  if found then
   if prior.book_id<>p_book_id or prior.kind<>p_kind or prior.body<>text_body or coalesce(prior.excerpt,reading_private.discussion_excerpt(prior.body))<>text_excerpt then raise exception 'SEQ_CONFLICT'; end if;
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
 perform reading_private.ensure_discussion_identity(u,p_book_id);
 insert into reading_private.discussion_posts(user_id,book_id,slot,kind,body,request_id,excerpt) values(u,p_book_id,s,p_kind,text_body,p_request_id,text_excerpt) returning id into p;
 return reading_private.post_json(p,u);
end $$;

drop function if exists public.edit_summary(uuid,text,boolean);
create or replace function public.edit_summary(p_post_id uuid,p_body text,p_withdraw boolean default false,p_excerpt text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); text_body text:=btrim(p_body); text_excerpt text;
begin
 if text_body is null or text_body ~ '^[[:space:]]*$' or char_length(text_body) not between 1 and 6000 or p_withdraw is null then raise exception 'INVALID_INPUT'; end if;
 if p_excerpt is not null then
  text_excerpt:=btrim(regexp_replace(p_excerpt,'[[:space:]]+',' ','g'));
  if char_length(text_excerpt) not between 1 and 200 then raise exception 'INVALID_EXCERPT'; end if;
 end if;
 perform 1 from public.profiles where id=u for update;
 update reading_private.discussion_posts set body=text_body,excerpt=coalesce(text_excerpt,excerpt,reading_private.discussion_excerpt(text_body)),withdrawn=p_withdraw,updated_at=clock_timestamp() where id=p_post_id and user_id=u;
 if not found then raise exception 'FORBIDDEN'; end if;
 return reading_private.post_json(p_post_id,u);
end $$;

revoke all on function reading_private.discussion_excerpt(text),reading_private.post_json(uuid,uuid) from public,anon,authenticated;
revoke all on function public.save_reading_note(uuid,text),public.finish_book_session(uuid,uuid,integer,text,boolean),public.delete_reading_note(uuid),public.my_reading_one_lines(integer),public.publish_summary(uuid,text,text,uuid,text),public.edit_summary(uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.save_reading_note(uuid,text),public.finish_book_session(uuid,uuid,integer,text,boolean),public.delete_reading_note(uuid),public.my_reading_one_lines(integer),public.publish_summary(uuid,text,text,uuid,text),public.edit_summary(uuid,text,boolean,text) to authenticated;
notify pgrst,'reload schema';
commit;
