-- Apply after 001 through 006. The website replaces records on page change,
-- with at most five entries per page; old history RPCs remain compatible.
begin;
create or replace function public.my_reading_history_page(p_book_id uuid default null,p_page integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); total integer; pages integer; page integer; items jsonb;
begin
 if p_page is null or p_page<1 or p_page>20001 then raise exception 'INVALID_INPUT'; end if;
 select count(*)::integer into total from public.reading_visits where user_id=u and ended_at is not null and (p_book_id is null or book_id=p_book_id);
 pages:=greatest(1,ceil(total/5.0)::integer);page:=least(p_page,pages);
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'book',reading_private.book_json(q.book_id),'startedAt',q.started_at,'endedAt',q.ended_at,'seconds',reading_private.total_seconds(u,q.id),'note',n.body) order by q.started_at desc,q.id),'[]'::jsonb) into items
 from (select * from public.reading_visits where user_id=u and ended_at is not null and (p_book_id is null or book_id=p_book_id) order by started_at desc,id limit 5 offset (page-1)*5) q
 left join public.reading_notes n on n.visit_id=q.id and n.user_id=u;
 return jsonb_build_object('items',items,'total',total,'page',page,'pages',pages,'pageSize',5);
end $$;

create or replace function public.my_reading_one_lines_page(p_page integer default 1) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=reading_private.require_user(); total integer; pages integer; page integer; items jsonb;
begin
 if p_page is null or p_page<1 or p_page>20001 then raise exception 'INVALID_INPUT'; end if;
 select count(*)::integer into total from public.reading_visits v join public.reading_notes n on n.visit_id=v.id and n.user_id=u where v.user_id=u and v.ended_at is not null;
 pages:=greatest(1,ceil(total/5.0)::integer);page:=least(p_page,pages);
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'book',reading_private.book_json(q.book_id),'startedAt',q.started_at,'endedAt',q.ended_at,'seconds',reading_private.total_seconds(u,q.id),'note',q.body) order by q.started_at desc,q.id),'[]'::jsonb) into items
 from (select v.*,n.body from public.reading_visits v join public.reading_notes n on n.visit_id=v.id and n.user_id=u where v.user_id=u and v.ended_at is not null order by v.started_at desc,v.id limit 5 offset (page-1)*5) q;
 return jsonb_build_object('items',items,'total',total,'page',page,'pages',pages,'pageSize',5);
end $$;

revoke all on function public.my_reading_history_page(uuid,integer),public.my_reading_one_lines_page(integer) from public,anon,authenticated;
grant execute on function public.my_reading_history_page(uuid,integer),public.my_reading_one_lines_page(integer) to authenticated;
notify pgrst,'reload schema';
commit;
