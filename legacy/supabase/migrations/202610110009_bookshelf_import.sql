begin;
create table if not exists reading_private.shelf_import_receipts(
 user_id uuid not null references public.profiles(id) on delete cascade,request_id uuid not null,payload jsonb not null,response jsonb not null,created_at timestamptz not null default clock_timestamp(),primary key(user_id,request_id)
);
revoke all on reading_private.shelf_import_receipts from public,anon,authenticated;
create or replace function reading_private.check_shelf_candidate(c jsonb) returns void language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(c) is distinct from 'object' or c->>'provider' is null or c->>'provider' not in('manual','file','goodreads','weread','site') or char_length(coalesce(c->>'externalId','')) not between 1 and 200 or char_length(coalesce(c->>'rowId','')) not between 1 and 200 or exists(select 1 from jsonb_object_keys(c) k where k not in('rowId','provider','externalId','status','externalReadAt','externalProgress','sourcePrivate','issues','title','author','isbn','coverUrl','intro','sourceUrl')) then raise exception 'INVALID_INPUT';end if;
 perform reading_private.shelf_metadata(c);
 if c->>'externalProgress' is not null and ((c->>'externalProgress')::numeric not between 0 and 100) then raise exception 'INVALID_INPUT';end if;
 if c->>'externalReadAt' is not null and not isfinite((c->>'externalReadAt')::timestamptz) then raise exception 'INVALID_INPUT';end if;
end $$;
create or replace function public.preview_shelf_import(p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();c jsonb;m jsonb;dupe uuid;matches jsonb;result jsonb:='[]';
begin
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'INVALID_INPUT';end if;
 if jsonb_array_length(p_rows)>500 then raise exception 'TOO_MANY_ITEMS';end if;
 if octet_length(p_rows::text)>4000000 then raise exception 'PAYLOAD_TOO_LARGE';end if;
 for c in select value from jsonb_array_elements(p_rows) loop
  perform reading_private.check_shelf_candidate(c);m:=reading_private.shelf_metadata(c);
  select entry_id into dupe from reading_private.shelf_sources where user_id=u and provider=c->>'provider' and external_id=c->>'externalId';
  select coalesce(jsonb_agg(reading_private.shelf_item(id) order by added_at,id),'[]') into matches from (select e.* from reading_private.shelf_entries e where user_id=u and
   ((m->>'isbn' is not null and metadata->>'isbn'=m->>'isbn') or
   (regexp_replace(lower(metadata->>'title'),'\s+','','g')=regexp_replace(lower(m->>'title'),'\s+','','g') and regexp_replace(lower(metadata->>'author'),'\s+','','g')=regexp_replace(lower(m->>'author'),'\s+','','g')) or id=dupe) order by added_at,id limit 30) q;
  result:=result||jsonb_build_array(jsonb_build_object('rowId',c->>'rowId','duplicateId',dupe,'candidates',matches));
 end loop;return result;
end $$;
create or replace function public.import_shelf_batch(p_request_id uuid,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();receipt reading_private.shelf_import_receipts%rowtype;r jsonb;c jsonb;ch jsonb;m jsonb;act text;target uuid;bound uuid;e reading_private.shelf_entries%rowtype;added integer:=0;updated integer:=0;skipped integer:=0;items jsonb:='[]';result jsonb;
begin
 if p_request_id is null or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'INVALID_INPUT';end if;
 if jsonb_array_length(p_rows)>50 then raise exception 'TOO_MANY_ITEMS';end if;
 if octet_length(p_rows::text)>524288 then raise exception 'PAYLOAD_TOO_LARGE';end if;
 select * into receipt from reading_private.shelf_import_receipts where user_id=u and request_id=p_request_id;
 if found then if receipt.payload is distinct from p_rows then raise exception 'SEQ_CONFLICT';end if;return receipt.response;end if;
 perform reading_private.rate_guard(u,'shelf_import',30,clock_timestamp());
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r) is distinct from 'object' or exists(select 1 from jsonb_object_keys(r) k where k not in('candidate','choice')) then raise exception 'INVALID_INPUT';end if;
  c:=r->'candidate';ch:=r->'choice';perform reading_private.check_shelf_candidate(c);m:=reading_private.shelf_metadata(c);
  if jsonb_typeof(ch) is distinct from 'object' or exists(select 1 from jsonb_object_keys(ch) k where k not in('rowId','action','status','targetId')) or ch->>'rowId' is distinct from c->>'rowId' then raise exception 'INVALID_INPUT';end if;
  act:=ch->>'action';if act is null or act not in('new','skip','update','link') or ch->>'status' is null or ch->>'status' not in('want','reading','read') then raise exception 'INVALID_INPUT';end if;
  if act='skip' then skipped:=skipped+1;continue;end if;
  select entry_id into bound from reading_private.shelf_sources where user_id=u and provider=c->>'provider' and external_id=c->>'externalId';
  target:=nullif(ch->>'targetId','')::uuid;
  if act in('update','link') then
   select * into e from reading_private.shelf_entries where id=target and user_id=u;if not found then raise exception 'FORBIDDEN';end if;
   if bound is not null and bound<>target then raise exception 'SOURCE_ALREADY_LINKED';end if;
   if act='update' then
    perform public.update_shelf_entry(e.id,m,e.status);
    update reading_private.shelf_entries set external_read_at=coalesce((c->>'externalReadAt')::timestamptz,external_read_at) where id=e.id;
    updated:=updated+1;
   else skipped:=skipped+1;end if;
  elsif bound is not null then skipped:=skipped+1;continue;
  else
   if target is not null then raise exception 'INVALID_INPUT';end if;
   insert into reading_private.shelf_entries(user_id,metadata,status,source,external_read_at) values(u,m,ch->>'status',c->>'provider',(c->>'externalReadAt')::timestamptz) returning id into target;added:=added+1;
  end if;
  insert into reading_private.shelf_sources(user_id,provider,external_id,entry_id,external_progress,source_private) values(u,c->>'provider',c->>'externalId',target,(c->>'externalProgress')::numeric,coalesce((c->>'sourcePrivate')::boolean,false)) on conflict(user_id,provider,external_id) do nothing;
  if act='update' then update reading_private.shelf_sources set external_progress=(c->>'externalProgress')::numeric,source_private=coalesce((c->>'sourcePrivate')::boolean,false) where user_id=u and provider=c->>'provider' and external_id=c->>'externalId' and entry_id=target;end if;
  items:=items||jsonb_build_array(reading_private.shelf_item(target));
 end loop;
 result:=jsonb_build_object('requestId',p_request_id,'added',added,'updated',updated,'skipped',skipped,'items',items);
 insert into reading_private.shelf_import_receipts(user_id,request_id,payload,response) values(u,p_request_id,p_rows,result);return result;
end $$;
revoke all on function reading_private.check_shelf_candidate(jsonb),public.preview_shelf_import(jsonb),public.import_shelf_batch(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.preview_shelf_import(jsonb),public.import_shelf_batch(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
