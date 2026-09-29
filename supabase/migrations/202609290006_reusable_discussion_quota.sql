-- Apply after 001 through 005. Only currently published posts occupy slots.
-- Keep withdrawal drafts private; deletion removes text and keeps a minimal
-- request tombstone so a delayed publish retry cannot recreate deleted content.
begin;
alter table reading_private.discussion_posts add column if not exists deleted boolean not null default false;
alter table reading_private.discussion_posts drop constraint if exists discussion_posts_user_id_book_id_slot_key;
create unique index if not exists discussion_active_slot_unique on reading_private.discussion_posts(user_id,book_id,slot) where not withdrawn and not deleted;

create or replace function reading_private.available_discussion_slot(p_user uuid,p_book uuid,p_kind text) returns integer
language plpgsql set search_path='' as $$
declare s integer; used integer;
begin
 if p_kind='summary' then
  select candidate into s from generate_series(1,3) candidate
   where not exists(select 1 from reading_private.discussion_posts where user_id=p_user and book_id=p_book and slot=candidate and not withdrawn and not deleted)
   order by candidate limit 1;
  if s is null then raise exception 'SUMMARY_LIMIT'; end if;
 else
  select count(*) into used from reading_private.discussion_posts where user_id=p_user and book_id=p_book and slot<=3 and not withdrawn and not deleted;
  if used<3 then raise exception 'REFLECTION_NOT_READY'; end if;
  if exists(select 1 from reading_private.discussion_posts where user_id=p_user and book_id=p_book and slot=4 and not withdrawn and not deleted) then raise exception 'SUMMARY_LIMIT'; end if;
  s:=4;
 end if;
 return s;
end $$;

create or replace function reading_private.post_json(p_id uuid,p_user uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'body',p.body,'excerpt',coalesce(p.excerpt,reading_private.discussion_excerpt(p.body)),'kind',p.kind,'createdAt',p.created_at,'updatedAt',p.updated_at,'alias',a.alias,'anonymousId',a.anonymous_id,'mine',p.user_id=p_user,'withdrawn',p.withdrawn)
 from reading_private.discussion_posts p join reading_private.discussion_aliases a using(user_id,book_id) where p.id=p_id and not p.deleted
$$;

create or replace function public.discussion_list(p_book_id uuid,p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); posts jsonb; used integer; reflected boolean; identity jsonb;
begin
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'INVALID_INPUT'; end if;
 if not exists(select 1 from public.books where id=p_book_id) then raise exception 'INVALID_BOOK'; end if;
 perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
 identity:=reading_private.ensure_discussion_identity(u,p_book_id);
 select coalesce(jsonb_agg(reading_private.post_json(id,u)),'[]'::jsonb) into posts from
 (select id from reading_private.discussion_posts where book_id=p_book_id and not deleted and (not withdrawn or user_id=u) order by created_at desc,id limit 30 offset p_offset) q;
 select count(*) filter(where slot<=3)::integer,coalesce(bool_or(slot=4),false) into used,reflected
 from reading_private.discussion_posts where user_id=u and book_id=p_book_id and not withdrawn and not deleted;
 return jsonb_build_object('posts',posts,'usage',jsonb_build_object('summaries',used,'reflection',reflected),'identity',identity);
end $$;

create or replace function public.publish_summary(p_book_id uuid,p_body text,p_kind text default 'summary',p_request_id uuid default null,p_excerpt text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); s integer; p uuid; prior reading_private.discussion_posts%rowtype; text_body text:=btrim(p_body); text_excerpt text;
begin
 if text_body is null or text_body ~ '^[[:space:]]*$' or char_length(text_body) not between 1 and 6000 or p_kind is null or p_kind not in ('summary','reflection') then raise exception 'INVALID_INPUT'; end if;
 text_excerpt:=case when p_excerpt is null then reading_private.discussion_excerpt(text_body) else btrim(regexp_replace(p_excerpt,'[[:space:]]+',' ','g')) end;
 if char_length(text_excerpt) not between 1 and 200 then raise exception 'INVALID_EXCERPT'; end if;
 perform 1 from public.profiles where id=u for update; if not found then raise exception 'PROFILE_REQUIRED'; end if;
 if p_request_id is not null then
  select * into prior from reading_private.discussion_posts where user_id=u and request_id=p_request_id;
  if found then
   if prior.deleted then raise exception 'POST_DELETED'; end if;
   if prior.book_id<>p_book_id or prior.kind<>p_kind or prior.body<>text_body or coalesce(prior.excerpt,reading_private.discussion_excerpt(prior.body))<>text_excerpt then raise exception 'SEQ_CONFLICT'; end if;
   return reading_private.post_json(prior.id,u);
  end if;
 end if;
 if not exists(select 1 from public.books where id=p_book_id) then raise exception 'INVALID_BOOK'; end if;
 s:=reading_private.available_discussion_slot(u,p_book_id,p_kind);
 perform reading_private.rate_guard(u,'publish_summary',20,clock_timestamp());
 perform reading_private.ensure_discussion_identity(u,p_book_id);
 insert into reading_private.discussion_posts(user_id,book_id,slot,kind,body,request_id,excerpt) values(u,p_book_id,s,p_kind,text_body,p_request_id,text_excerpt) returning id into p;
 return reading_private.post_json(p,u);
end $$;

create or replace function public.edit_summary(p_post_id uuid,p_body text,p_withdraw boolean default false,p_excerpt text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); prior reading_private.discussion_posts%rowtype; s integer; text_body text:=btrim(p_body); text_excerpt text;
begin
 if text_body is null or text_body ~ '^[[:space:]]*$' or char_length(text_body) not between 1 and 6000 or p_withdraw is null then raise exception 'INVALID_INPUT'; end if;
 if p_excerpt is not null then
  text_excerpt:=btrim(regexp_replace(p_excerpt,'[[:space:]]+',' ','g'));
  if char_length(text_excerpt) not between 1 and 200 then raise exception 'INVALID_EXCERPT'; end if;
 end if;
 perform 1 from public.profiles where id=u for update;
 select * into prior from reading_private.discussion_posts where id=p_post_id and user_id=u;
 if not found then raise exception 'FORBIDDEN'; end if;
 if prior.deleted then raise exception 'POST_DELETED'; end if;
 s:=prior.slot;
 if prior.withdrawn and not p_withdraw then s:=reading_private.available_discussion_slot(u,prior.book_id,prior.kind); end if;
 update reading_private.discussion_posts set slot=s,body=text_body,excerpt=coalesce(text_excerpt,excerpt,reading_private.discussion_excerpt(text_body)),withdrawn=p_withdraw,updated_at=clock_timestamp() where id=p_post_id and user_id=u;
 return reading_private.post_json(p_post_id,u);
end $$;

create or replace function public.delete_summary(p_post_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); prior reading_private.discussion_posts%rowtype;
begin
 perform 1 from public.profiles where id=u for update;
 select * into prior from reading_private.discussion_posts where id=p_post_id and user_id=u;
 if not found then raise exception 'FORBIDDEN'; end if;
 if prior.deleted then return; end if;
 update reading_private.discussion_posts set deleted=true,withdrawn=true,body='[已删除]',excerpt='[已删除]',updated_at=clock_timestamp() where id=p_post_id and user_id=u;
end $$;

revoke all on function reading_private.available_discussion_slot(uuid,uuid,text),reading_private.post_json(uuid,uuid) from public,anon,authenticated;
revoke all on function public.discussion_list(uuid,integer),public.publish_summary(uuid,text,text,uuid,text),public.edit_summary(uuid,text,boolean,text),public.delete_summary(uuid) from public,anon,authenticated;
grant execute on function public.discussion_list(uuid,integer),public.publish_summary(uuid,text,text,uuid,text),public.edit_summary(uuid,text,boolean,text),public.delete_summary(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
