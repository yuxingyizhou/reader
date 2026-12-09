-- Apply after 001, 002 and 003. Public anonymous identities are separate
-- from Auth IDs and usernames; each user gets a different identity per book.
begin;

alter table reading_private.discussion_aliases add column if not exists anonymous_id uuid not null default gen_random_uuid();

create or replace function reading_private.random_discussion_alias(p_id uuid) returns text
language sql immutable strict set search_path='' as $$
 select '匿名读者 '||
 (array['静谧','晚晴','松间','晨光','微风','月色','溪畔','暖阳'])[1+get_byte(uuid_send(p_id),0)%8]||
 (array['松鼠','水獭','小鹿','白鹭','海獭','小猫','山雀','狐狸'])[1+get_byte(uuid_send(p_id),1)%8]||
 '·'||left(replace(p_id::text,'-',''),8)
$$;

-- Keep existing names unless they collide. Replaying the migration does not
-- change names or IDs already assigned. Old posts and quotas remain intact.
do $$
declare entry record; candidate text;
begin
 for entry in select user_id,book_id,alias from reading_private.discussion_aliases order by user_id,book_id loop
  if exists(select 1 from reading_private.discussion_aliases where alias=entry.alias and (user_id,book_id)<>(entry.user_id,entry.book_id)) then
   loop
    candidate:=reading_private.random_discussion_alias(gen_random_uuid());
    exit when not exists(select 1 from reading_private.discussion_aliases where alias=candidate);
   end loop;
   update reading_private.discussion_aliases set alias=candidate where user_id=entry.user_id and book_id=entry.book_id;
  end if;
 end loop;
end $$;
create unique index if not exists discussion_anonymous_id_unique on reading_private.discussion_aliases(anonymous_id);
create unique index if not exists discussion_alias_name_unique on reading_private.discussion_aliases(alias);

create or replace function reading_private.ensure_discussion_identity(p_user uuid,p_book uuid) returns jsonb
language plpgsql set search_path='' as $$
declare identity_id uuid; identity_name text;
begin
 select anonymous_id,alias into identity_id,identity_name from reading_private.discussion_aliases where user_id=p_user and book_id=p_book;
 if found then return jsonb_build_object('id',identity_id,'alias',identity_name); end if;
 loop
  identity_id:=gen_random_uuid();
  if identity_id=p_user then continue; end if;
  identity_name:=reading_private.random_discussion_alias(identity_id);
  begin
   insert into reading_private.discussion_aliases(user_id,book_id,anonymous_id,alias) values(p_user,p_book,identity_id,identity_name)
    on conflict(user_id,book_id) do nothing;
   select anonymous_id,alias into identity_id,identity_name from reading_private.discussion_aliases where user_id=p_user and book_id=p_book;
   return jsonb_build_object('id',identity_id,'alias',identity_name);
  exception when unique_violation then
   -- A random ID/name collision must generate another candidate, never reuse
   -- another person's identity or silently drop the author's mapping.
  end;
 end loop;
end $$;

create or replace function reading_private.post_json(p_id uuid,p_user uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'body',p.body,'kind',p.kind,'createdAt',p.created_at,'updatedAt',p.updated_at,'alias',a.alias,'anonymousId',a.anonymous_id,'mine',p.user_id=p_user,'withdrawn',p.withdrawn)
 from reading_private.discussion_posts p join reading_private.discussion_aliases a using(user_id,book_id) where p.id=p_id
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
 (select id from reading_private.discussion_posts where book_id=p_book_id and (not withdrawn or user_id=u) order by created_at desc,id limit 30 offset p_offset) q;
 select count(*) filter(where slot<=3)::integer,coalesce(bool_or(slot=4),false) into used,reflected from reading_private.discussion_posts where user_id=u and book_id=p_book_id;
 return jsonb_build_object('posts',posts,'usage',jsonb_build_object('summaries',used,'reflection',reflected),'identity',identity);
end $$;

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
 perform reading_private.ensure_discussion_identity(u,p_book_id);
 insert into reading_private.discussion_posts(user_id,book_id,slot,kind,body,request_id) values(u,p_book_id,s,p_kind,text_body,p_request_id) returning id into p;
 return reading_private.post_json(p,u);
end $$;

revoke all on function reading_private.random_discussion_alias(uuid),reading_private.ensure_discussion_identity(uuid,uuid),reading_private.post_json(uuid,uuid) from public,anon,authenticated;
revoke all on function public.discussion_list(uuid,integer),public.publish_summary(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.discussion_list(uuid,integer),public.publish_summary(uuid,text,text,uuid) to authenticated;
commit;
