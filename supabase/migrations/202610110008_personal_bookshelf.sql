-- Apply after 001–007. Private imports never enter public.books until explicit registration.
begin;
create table if not exists reading_private.shelf_entries(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
 book_id uuid references public.books(id), metadata jsonb not null,
 status text not null check(status in('want','reading','read')), source text not null default 'manual',
 hidden boolean not null default false, added_at timestamptz not null default clock_timestamp(),
 external_read_at timestamptz, unique(user_id,id)
);
create index if not exists shelf_owner on reading_private.shelf_entries(user_id,hidden,added_at,id);
create table if not exists reading_private.shelf_sources(
 user_id uuid not null, provider text not null check(provider in('manual','file','goodreads','weread','site')),
 external_id text not null check(char_length(external_id) between 1 and 200),entry_id uuid not null,
 external_progress numeric check(external_progress between 0 and 100),source_private boolean not null default false,
 primary key(user_id,provider,external_id),foreign key(user_id,entry_id) references reading_private.shelf_entries(user_id,id) on delete cascade
);
revoke all on reading_private.shelf_entries,reading_private.shelf_sources from public,anon,authenticated;

create or replace function reading_private.shelf_url(p_url text,p_cover boolean) returns text
language plpgsql immutable set search_path='' as $$
declare host text;
begin
 if p_url is null or p_url='' then return null; end if;
 if char_length(p_url)>2048 or p_url~'[[:cntrl:][:space:]\\]' or p_url !~ '^https://[^/?#]+([/?#]|$)' then return null; end if;
 host:=lower(substring(p_url from '^https://([^/?#]+)'));
 if host~'[@:]' then return null; end if;
 if (p_cover and (host='covers.openlibrary.org' or host~'(^|\.)qpic\.cn$')) or
 (not p_cover and host in('weread.qq.com','goodreads.com','www.goodreads.com','openlibrary.org','www.openlibrary.org')) then return p_url; end if;
 return null;
end $$;
create or replace function reading_private.shelf_metadata(p jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare t text:=btrim(p->>'title');a text:=btrim(p->>'author');isbn text:=nullif(regexp_replace(coalesce(p->>'isbn',''),'[\s-]','','g'),'');n integer:=0;i integer; intro text:=nullif(p->>'intro','');
begin
 if jsonb_typeof(p) is distinct from 'object' or t is null or a is null or char_length(t) not between 1 and 120 or char_length(a) not between 1 and 100 or char_length(coalesce(intro,''))>4000 then raise exception 'INVALID_INPUT'; end if;
 if isbn is not null then
  isbn:=upper(isbn);
  if isbn~'^[0-9]{13}$' then for i in 1..13 loop n:=n+substring(isbn,i,1)::int*(case when i%2=0 then 3 else 1 end);end loop;
  elsif isbn~'^[0-9]{9}[0-9X]$' then for i in 1..10 loop n:=n+(case when substring(isbn,i,1)='X' then 10 else substring(isbn,i,1)::int end)*(11-i);end loop;
  else raise exception 'INVALID_ISBN';end if;
  if (char_length(isbn)=13 and n%10<>0) or (char_length(isbn)=10 and n%11<>0) then raise exception 'INVALID_ISBN';end if;
 end if;
 return jsonb_build_object('title',t,'author',a,'isbn',isbn,'intro',intro,'coverUrl',reading_private.shelf_url(p->>'coverUrl',true),'sourceUrl',reading_private.shelf_url(p->>'sourceUrl',false));
end $$;
create or replace function reading_private.shelf_item(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select e.metadata||jsonb_build_object('id',e.id,'bookId',e.book_id,'status',e.status,'source',e.source,'addedAt',e.added_at,'hidden',e.hidden,
 'externalProgress',(select s.external_progress from reading_private.shelf_sources s where s.user_id=e.user_id and s.entry_id=e.id order by (s.provider='weread') desc,s.provider,s.external_id limit 1),
 'lastReadAt',greatest(e.external_read_at,(select max(v.started_at) from public.reading_visits v where v.user_id=e.user_id and v.book_id=e.book_id)),
 'seconds',coalesce((select sum(s.seconds) from public.reading_visits v join public.reading_segments s on s.visit_id=v.id where v.user_id=e.user_id and v.book_id=e.book_id),0),
 'amberCreatedAt',(select created_at from public.book_ambers where user_id=e.user_id and book_id=e.book_id)) from reading_private.shelf_entries e where e.id=p_id
$$;
create or replace function reading_private.shelf_lock() returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.require_user();begin
 perform 1 from public.profiles where id=u for update;if not found then raise exception 'PROFILE_REQUIRED';end if;return u;
end $$;
create or replace function public.my_personal_shelf(p_query text default '',p_status text default 'all',p_sort text default 'added',p_page integer default 1) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();cnt jsonb;total integer;pages integer;page integer;items jsonb;
begin
 if p_page is null or p_page<1 or char_length(coalesce(p_query,''))>120 or p_status is null or p_status not in('all','want','reading','read') or p_sort is null or p_sort not in('added','readAt','title','author') then raise exception 'INVALID_INPUT';end if;
 perform reading_private.reconcile_ambers(u);
 select jsonb_build_object('all',count(*),'want',count(*) filter(where status='want'),'reading',count(*) filter(where status='reading'),'read',count(*) filter(where status='read')) into cnt from reading_private.shelf_entries where user_id=u and not hidden;
 select count(*) into total from reading_private.shelf_entries where user_id=u and not hidden and (p_status='all' or status=p_status) and position(lower(btrim(coalesce(p_query,''))) in lower(metadata->>'title'||' '||(metadata->>'author')))>0;
 pages:=greatest(1,ceil(total/24.0)::integer);page:=least(p_page,pages);
 select coalesce(jsonb_agg(item order by ord),'[]'::jsonb) into items from (
 select reading_private.shelf_item(id) item,row_number() over(order by
 case when p_sort='added' then added_at end desc,
 case when p_sort='readAt' then (reading_private.shelf_item(id)->>'lastReadAt')::timestamptz end desc nulls last,
 case when p_sort='title' then metadata->>'title' end,case when p_sort='author' then metadata->>'author' end,id) ord
 from reading_private.shelf_entries where user_id=u and not hidden and (p_status='all' or status=p_status) and position(lower(btrim(coalesce(p_query,''))) in lower(metadata->>'title'||' '||(metadata->>'author')))>0
 order by ord limit 24 offset (page-1)*24) q;
 return jsonb_build_object('items',items,'total',total,'pages',pages,'page',page,'pageSize',24,'counts',cnt);
end $$;
create or replace function public.add_shelf_entry(p_metadata jsonb,p_status text default 'want') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();m jsonb:=reading_private.shelf_metadata(p_metadata);id uuid;
begin
 if p_status is null or p_status not in('want','reading','read') then raise exception 'INVALID_INPUT';end if;
 perform reading_private.rate_guard(u,'shelf_manual',30,clock_timestamp());
 insert into reading_private.shelf_entries(user_id,metadata,status) values(u,m,p_status) returning shelf_entries.id into id;return reading_private.shelf_item(id);
end $$;
create or replace function public.update_shelf_entry(p_entry_id uuid,p_metadata jsonb,p_status text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();e reading_private.shelf_entries%rowtype;m jsonb:=reading_private.shelf_metadata(p_metadata);
begin
 select * into e from reading_private.shelf_entries where id=p_entry_id and user_id=u;if not found then raise exception 'FORBIDDEN';end if;
 if p_status is null or p_status not in('want','reading','read') then raise exception 'INVALID_INPUT';end if;
 if e.book_id is not null and (m->>'title' is distinct from e.metadata->>'title' or m->>'author' is distinct from e.metadata->>'author') then raise exception 'BOOK_IDENTITY_LOCKED';end if;
 update reading_private.shelf_entries set metadata=m,status=p_status where id=e.id;return reading_private.shelf_item(e.id);
end $$;
create or replace function public.hide_shelf_entry(p_entry_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();begin update reading_private.shelf_entries set hidden=true where id=p_entry_id and user_id=u;if not found then raise exception 'FORBIDDEN';end if;end $$;
create or replace function public.restore_shelf_entry(p_entry_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();begin update reading_private.shelf_entries set hidden=false where id=p_entry_id and user_id=u;if not found then raise exception 'FORBIDDEN';end if;return reading_private.shelf_item(p_entry_id);end $$;
create or replace function public.register_shelf_book(p_entry_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();e reading_private.shelf_entries%rowtype;b jsonb;
begin
 select * into e from reading_private.shelf_entries where id=p_entry_id and user_id=u and not hidden;if not found then raise exception 'FORBIDDEN';end if;
 if e.book_id is null then b:=public.add_book(e.metadata->>'title',e.metadata->>'author');update reading_private.shelf_entries set book_id=(b->>'id')::uuid where id=e.id;else b:=reading_private.book_json(e.book_id);end if;return b;
end $$;
create or replace function reading_private.visit_shelf() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.book_id is not null and not exists(select 1 from reading_private.shelf_entries where user_id=new.user_id and book_id=new.book_id) then
 insert into reading_private.shelf_entries(user_id,book_id,metadata,status,source,added_at) select new.user_id,b.id,reading_private.shelf_metadata(jsonb_build_object('title',b.title,'author',b.author)),'reading','site',new.started_at from public.books b where b.id=new.book_id;
 end if;return new;
end $$;
drop trigger if exists visit_personal_shelf on public.reading_visits;
create trigger visit_personal_shelf after insert or update of book_id on public.reading_visits for each row execute function reading_private.visit_shelf();
insert into reading_private.shelf_entries(user_id,book_id,metadata,status,source,added_at)
 select v.user_id,b.id,reading_private.shelf_metadata(jsonb_build_object('title',b.title,'author',b.author)),'reading','site',min(v.started_at)
 from public.reading_visits v join public.books b on b.id=v.book_id where not exists(select 1 from reading_private.shelf_entries e where e.user_id=v.user_id and e.book_id=b.id) group by v.user_id,b.id;
create or replace function public.shelf_reading_context() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();r jsonb;begin select jsonb_build_object('roomId',room_id,'bookId',book_id) into r from public.reading_visits where user_id=u and ended_at is null and lease_until>clock_timestamp();return r;end $$;
create or replace function public.get_personal_shelf_entry(p_entry_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();begin
 if not exists(select 1 from reading_private.shelf_entries where id=p_entry_id and user_id=u and not hidden) then raise exception 'FORBIDDEN';end if;
 perform reading_private.reconcile_ambers(u);return reading_private.shelf_item(p_entry_id);
end $$;
revoke all on function public.get_personal_shelf_entry(uuid) from public,anon,authenticated;
grant execute on function public.get_personal_shelf_entry(uuid) to authenticated;
create or replace function public.my_removed_shelf(p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();total integer;pages integer;page integer;items jsonb;cnt jsonb;
begin
 if p_page is null or p_page<1 then raise exception 'INVALID_INPUT';end if;
 select count(*),jsonb_build_object('all',count(*),'want',count(*) filter(where status='want'),'reading',count(*) filter(where status='reading'),'read',count(*) filter(where status='read')) into total,cnt from reading_private.shelf_entries where user_id=u and hidden;
 pages:=greatest(1,ceil(total/24.0)::int);page:=least(p_page,pages);
 select coalesce(jsonb_agg(reading_private.shelf_item(id) order by added_at desc,id),'[]') into items from (select id,added_at from reading_private.shelf_entries where user_id=u and hidden order by added_at desc,id limit 24 offset (page-1)*24) q;
 return jsonb_build_object('items',items,'total',total,'page',page,'pages',pages,'pageSize',24,'counts',cnt);
end $$;
revoke all on function public.my_removed_shelf(integer) from public,anon,authenticated;
grant execute on function public.my_removed_shelf(integer) to authenticated;
create or replace function public.bookshelf_service_ready() returns boolean language sql stable security definer set search_path='' as $$
 select to_regclass('reading_private.shelf_entries') is not null and to_regclass('reading_private.shelf_sources') is not null and to_regclass('reading_private.shelf_import_receipts') is not null
 and not exists(select 1 from unnest(array['public.my_personal_shelf(text,text,text,integer)','public.get_personal_shelf_entry(uuid)','public.my_removed_shelf(integer)','public.register_shelf_book(uuid)','public.preview_shelf_import(jsonb)','public.import_shelf_batch(uuid,jsonb)','public.claim_weread_preview()']) f
 where not coalesce(has_function_privilege('authenticated',to_regprocedure(f),'EXECUTE'),false))
$$;
revoke all on function reading_private.shelf_url(text,boolean),reading_private.shelf_metadata(jsonb),reading_private.shelf_item(uuid),reading_private.shelf_lock(),reading_private.visit_shelf() from public,anon,authenticated;
revoke all on function public.my_personal_shelf(text,text,text,integer),public.add_shelf_entry(jsonb,text),public.update_shelf_entry(uuid,jsonb,text),public.hide_shelf_entry(uuid),public.restore_shelf_entry(uuid),public.register_shelf_book(uuid),public.shelf_reading_context(),public.bookshelf_service_ready() from public,anon,authenticated;
grant execute on function public.my_personal_shelf(text,text,text,integer),public.add_shelf_entry(jsonb,text),public.update_shelf_entry(uuid,jsonb,text),public.hide_shelf_entry(uuid),public.restore_shelf_entry(uuid),public.register_shelf_book(uuid),public.shelf_reading_context() to authenticated;
grant execute on function public.bookshelf_service_ready() to anon,authenticated;
notify pgrst,'reload schema';
commit;
