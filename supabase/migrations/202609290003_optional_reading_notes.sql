-- Apply after 001 and 002. Ending a reading always saves its visit;
-- private notes are optional and can still be added later.
begin;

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
 if v.ended_at is null then result:=public.reading_command(p_visit_id,p_epoch,p_seq,'leave',null,p_activity);
 else
  result:=jsonb_build_object('room',jsonb_build_object('id',v.room_id,'name','','capacity',10,'visibility','invite','ownerId',null,'occupied',0),'seats','[]'::jsonb,'visit',null,'serverNow',clock_timestamp(),'visitSeconds',reading_private.total_seconds(u,v.id));
 end if;
 if text_body<>'' then perform public.save_reading_note(v.id,text_body); end if;
 perform reading_private.reconcile_ambers(u);
 insert into reading_private.finish_receipts(visit_id,epoch,seq,body,activity,response) values(v.id,p_epoch,p_seq,text_body,p_activity,result);
 return result;
end $$;

revoke all on function public.finish_book_session(uuid,uuid,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.finish_book_session(uuid,uuid,integer,text,boolean) to authenticated;
commit;
