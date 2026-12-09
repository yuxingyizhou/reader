begin;
create or replace function public.claim_weread_preview() returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=reading_private.shelf_lock();begin
 if not exists(select 1 from auth.users where id=u and not is_anonymous) then raise exception 'FORMAL_ACCOUNT_REQUIRED';end if;
 perform reading_private.rate_guard(u,'weread_preview',3,clock_timestamp());
end $$;
revoke all on function public.claim_weread_preview() from public,anon,authenticated;
grant execute on function public.claim_weread_preview() to authenticated;
create or replace function public.bookshelf_service_ready() returns boolean language sql stable security definer set search_path='' as $$
 select to_regclass('reading_private.shelf_entries') is not null and to_regclass('reading_private.shelf_sources') is not null and to_regclass('reading_private.shelf_import_receipts') is not null
 and not exists(select 1 from unnest(array['public.my_personal_shelf(text,text,text,integer)','public.get_personal_shelf_entry(uuid)','public.my_removed_shelf(integer)','public.register_shelf_book(uuid)','public.preview_shelf_import(jsonb)','public.import_shelf_batch(uuid,jsonb)','public.claim_weread_preview()']) f
 where not coalesce(has_function_privilege('authenticated',to_regprocedure(f),'EXECUTE'),false))
$$;
revoke all on function public.bookshelf_service_ready() from public,anon,authenticated;
grant execute on function public.bookshelf_service_ready() to anon,authenticated;
notify pgrst,'reload schema';
commit;
