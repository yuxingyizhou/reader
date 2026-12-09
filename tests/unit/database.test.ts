import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLIENT_A, CLIENT_B, DatabaseHarness, PUBLIC_ROOM } from '../integration/legacy/db-harness';

describe('production PostgreSQL RPC and authorization', () => {
  const h = new DatabaseHarness();
  beforeAll(() => h.start());
  beforeEach(() => h.reset());
  afterAll(() => h.db.close());

  async function reader(index = 1) {
    const user = await h.user(index);
    const bootstrap = await h.rpc(user, 'bootstrap_profile');
    return { user, bootstrap };
  }
  async function seated(index = 1, room = PUBLIC_ROOM) {
    const r = await reader(index);
    return { ...r, snapshot: await h.rpc(r.user, 'join_session', [room, CLIENT_A]) };
  }

  it('bootstraps anonymous users idempotently with a private solo room and safe defaults', async () => {
    const user = await h.user(1);
    const first = await h.rpc(user, 'bootstrap_profile').catch(() => null);
    expect(first, 'a guest must receive a persisted profile and solo-room identity').toBeTruthy();
    expect(first.profile).toMatchObject({ id: user, avatar: 'fox', totalSeconds: 0 });
    expect(first.profile.nickname.length).toBeGreaterThan(0);
    const second = await h.rpc(user, 'bootstrap_profile', ['新名字']);
    expect(second).toEqual(first);
    const solo = await h.rpc(user, 'room_snapshot', [first.soloRoomId]);
    expect(solo.room).toMatchObject({ visibility: 'private', capacity: 1, ownerId: user, occupied: 0 });
    await expect(h.rpc(null, 'bootstrap_profile')).rejects.toThrow('UNAUTHENTICATED');
  });

  it('lists only public rooms and refuses another reader’s solo room', async () => {
    const a = await reader(1); const b = await reader(2);
    const rooms = await h.rpc(a.user, 'list_open_rooms');
    expect(rooms).toHaveLength(1); expect(rooms[0].id).toBe(PUBLIC_ROOM);
    await expect(h.rpc(b.user, 'room_snapshot', [a.bootstrap.soloRoomId])).rejects.toThrow('FORBIDDEN');
  });

  it('lists only my owned shared rooms including invitation rooms after leaving',async()=>{
    const owner=await reader(1); const other=await reader(2); const guest=await reader(3);
    const invitationRoom=await h.rpc(owner.user,'create_room',['好友晚读','invite']);
    const publicRoom=await h.rpc(other.user,'create_room',['日间共读','public']);
    const joined=await h.rpc(owner.user,'join_session',[invitationRoom.id,CLIENT_A]);
    const mine=await h.rpc(owner.user,'list_my_rooms').catch(()=>null);
    expect(mine,'owned invitation rooms must remain discoverable outside the public hall').toEqual([{...invitationRoom,occupied:1}]);
    await h.command(owner.user,joined.visit,'leave');
    expect(await h.rpc(owner.user,'list_my_rooms')).toEqual([invitationRoom]);
    expect(await h.rpc(other.user,'list_my_rooms')).toEqual([publicRoom]);
    expect(await h.rpc(guest.user,'list_my_rooms')).toEqual([]);
    expect(await h.as(guest.user,'select id from public.rooms where id=$1',[invitationRoom.id])).toEqual([]);
    const invite=await h.rpc(owner.user,'rotate_invite',[invitationRoom.id]);
    await h.rpc(guest.user,'room_snapshot',[invitationRoom.id,invite]);
    expect(await h.rpc(guest.user,'list_my_rooms')).toEqual([]);
    await expect(h.rpc(null,'list_my_rooms')).rejects.toThrow('UNAUTHENTICATED');
    await h.db.transaction(async tx=>{await tx.exec('set local role anon');await expect(tx.query('select public.list_my_rooms()')).rejects.toThrow('permission denied');});
  });

  it('allocates all ten distinct seats and rejects an eleventh user', async () => {
    const seats = [];
    for (let i = 1; i <= 10; i++) seats.push((await seated(i)).snapshot.visit.seatNo);
    expect(seats).toEqual([1,2,3,4,5,6,7,8,9,10]);
    const r = await reader(11);
    await expect(h.rpc(r.user, 'join_session', [PUBLIC_ROOM, CLIENT_A])).rejects.toThrow('ROOM_FULL');
    const snapshot = await h.rpc(r.user, 'room_snapshot', [PUBLIC_ROOM]);
    expect(snapshot.room.occupied).toBe(10); expect(snapshot.seats).toHaveLength(10);
    expect(snapshot.seats[0]).toMatchObject({ seatNo: 1, nickname: expect.any(String), avatar: 'fox', state: 'reading', leaseUntil: expect.any(String) });
  });

  it('recovers the same client but requires explicit takeover and invalidates the old epoch', async () => {
    const a = await seated(); const old = a.snapshot.visit;
    expect((await h.rpc(a.user, 'join_session', [PUBLIC_ROOM, CLIENT_A])).visit.id).toBe(old.id);
    await expect(h.rpc(a.user, 'join_session', [PUBLIC_ROOM, CLIENT_B])).rejects.toThrow('ACTIVE_VISIT_EXISTS');
    const taken = await h.rpc(a.user, 'join_session', [PUBLIC_ROOM, CLIENT_B, null, true]);
    expect(taken.visit.epoch).not.toBe(old.epoch); expect(taken.visit.id).toBe(old.id);
    await expect(h.command(a.user, old, 'move', 2)).rejects.toThrow('STALE_EPOCH');
    const b = await reader(2);
    await expect(h.command(b.user, taken.visit, 'heartbeat')).rejects.toThrow('FORBIDDEN');
  });

  it('moves atomically and keeps the original seat when the target is occupied', async () => {
    const a = await seated(1); await seated(2);
    await expect(h.command(a.user, a.snapshot.visit, 'move', 2)).rejects.toThrow('SEAT_TAKEN');
    expect((await h.rpc(a.user, 'room_snapshot', [PUBLIC_ROOM])).visit.seatNo).toBe(1);
    const moved = await h.command(a.user, a.snapshot.visit, 'move', 5);
    expect(moved.visit.seatNo).toBe(5); expect(moved.room.occupied).toBe(2);
    await expect(h.command(a.user, moved.visit, 'move', 11)).rejects.toThrow('INVALID_SEAT');
  });

  it('confirms server intervals once and rejects altered retries or sequence gaps', async () => {
    const a = await seated(); const v = a.snapshot.visit; await h.age(v.id, 15);
    const args = [v.id, v.epoch, 1, 'heartbeat', null, false];
    const first = await h.rpc(a.user, 'reading_command', args);
    expect(first.visit.seconds).toBeGreaterThanOrEqual(15); expect(first.visit.seconds).toBeLessThan(16);
    await h.age(v.id, 15);
    const retry = await h.rpc(a.user, 'reading_command', args);
    expect(retry).toEqual(first);
    await expect(h.rpc(a.user, 'reading_command', [v.id,v.epoch,1,'rest'])).rejects.toThrow('SEQ_CONFLICT');
    await expect(h.rpc(a.user, 'reading_command', [v.id,v.epoch,3,'heartbeat'])).rejects.toThrow('SEQ_GAP');
    expect((await h.rpc(a.user, 'reading_summary')).totalSeconds).toBe(first.visit.seconds);
  });

  it('does not credit gaps over twenty seconds and expires leases after forty-five seconds', async () => {
    const a = await seated(); await h.age(a.snapshot.visit.id, 21);
    const gap = await h.command(a.user, a.snapshot.visit, 'heartbeat'); expect(gap.visit.seconds).toBe(0);
    await h.db.query("update public.reading_visits set lease_until=clock_timestamp()-interval '1 second' where id=$1", [gap.visit.id]);
    const expired = await h.rpc(a.user, 'room_snapshot', [PUBLIC_ROOM]);
    expect(expired.visit).toBeNull(); expect(expired.seats).toHaveLength(0);
    await expect(h.command(a.user, gap.visit, 'heartbeat')).rejects.toThrow('VISIT_ENDED');
    expect((await h.rpc(a.user, 'reading_summary')).totalSeconds).toBe(0);
  });

  it('pauses on rest, never credits rest, and releases the seat after five minutes', async () => {
    const a = await seated(); await h.age(a.snapshot.visit.id, 15);
    const rest = await h.command(a.user, a.snapshot.visit, 'rest'); const seconds = rest.visit.seconds;
    expect(rest.visit.state).toBe('resting'); await h.age(rest.visit.id, 15);
    const beat = await h.command(a.user, rest.visit, 'heartbeat'); expect(beat.visit.seconds).toBe(seconds);
    await h.db.query("update public.reading_visits set resting_at=clock_timestamp()-interval '301 seconds' where id=$1", [beat.visit.id]);
    const snapshot = await h.rpc(a.user, 'room_snapshot', [PUBLIC_ROOM]);
    expect(snapshot.visit).toBeNull(); expect(snapshot.seats).toHaveLength(0);
  });

  it('prompts at two hours, confirms without backfill, and ends after fifteen minutes unanswered', async () => {
    const a = await seated(); await h.age(a.snapshot.visit.id, 15);
    await h.db.query("update public.reading_visits set last_activity_at=clock_timestamp()-interval '2 hours' where id=$1", [a.snapshot.visit.id]);
    const prompt = await h.command(a.user, a.snapshot.visit, 'heartbeat');
    expect(prompt.visit.state).toBe('prompt'); expect(prompt.visit.idlePromptAt).toBeTruthy();
    // The confirmed interval preceding the cutoff is valid; the prompt itself is paused.
    expect(prompt.visit.seconds).toBeGreaterThanOrEqual(14); expect(prompt.visit.seconds).toBeLessThan(16);
    await h.age(prompt.visit.id, 15);
    const confirm = await h.command(a.user, prompt.visit, 'confirm', null, true);
    expect(confirm.visit.state).toBe('reading'); expect(confirm.visit.seconds).toBe(prompt.visit.seconds);
    await h.db.query("update public.reading_visits set state='prompt', idle_prompt_at=clock_timestamp()-interval '901 seconds' where id=$1", [confirm.visit.id]);
    const ended = await h.command(a.user, confirm.visit, 'confirm', null, true);
    expect(ended.visit).toBeNull(); expect(ended.seats).toHaveLength(0);
  });

  it('returns an idempotent leave receipt with the final visit seconds', async () => {
    const a = await seated(); await h.age(a.snapshot.visit.id, 15);
    const leave = await h.command(a.user, a.snapshot.visit, 'leave');
    expect(leave.visit).toBeNull(); expect(leave.visitSeconds).toBeGreaterThanOrEqual(15); expect(leave.seats).toHaveLength(0);
    expect(await h.command(a.user, a.snapshot.visit, 'leave')).toEqual(leave);
    expect((await h.rpc(a.user, 'reading_summary')).totalSeconds).toBe(leave.visitSeconds);
  });

  it('splits UTC segments at Shanghai midnight into the same authoritative ledger', async () => {
    const a = await seated();
    // Privileged fixture exercises the production splitter at a deterministic midnight; no RPC accepts time.
    await h.db.query("select reading_private.credit_interval($1, 42, '2026-09-28T15:59:50Z', '2026-09-28T16:00:05Z')", [a.snapshot.visit.id]);
    const sum = await h.rpc(a.user, 'reading_summary');
    expect(sum.totalSeconds).toBe(15);
    expect(sum.days).toEqual([{day:'2026-09-29',seconds:5},{day:'2026-09-28',seconds:10}]);
    expect((await h.rpc(a.user, 'bootstrap_profile')).profile.totalSeconds).toBe(15);
  });

  it('guards invitations, owner edits, rotation and revocation while hiding invite rooms from the hall', async () => {
    const a = await reader(1); const b = await reader(2);
    const room = await h.rpc(a.user, 'create_room', ['夜读小组','invite']);
    await expect(h.rpc(b.user, 'room_snapshot', [room.id])).rejects.toThrow('INVITE_INVALID');
    const token = await h.rpc(a.user, 'rotate_invite', [room.id]); expect(token.length).toBeGreaterThanOrEqual(64);
    expect((await h.rpc(b.user, 'room_snapshot', [room.id, token])).room.id).toBe(room.id);
    await expect(h.rpc(b.user, 'rotate_invite', [room.id])).rejects.toThrow('FORBIDDEN');
    const next = await h.rpc(a.user, 'rotate_invite', [room.id]); expect(next).not.toBe(token);
    await expect(h.rpc(b.user, 'join_session', [room.id, CLIENT_A, token])).rejects.toThrow('INVITE_INVALID');
    await h.rpc(b.user, 'join_session', [room.id, CLIENT_A, next]);
    await h.rpc(a.user, 'revoke_invite', [room.id]);
    await expect(h.rpc(b.user, 'room_snapshot', [room.id])).rejects.toThrow('INVITE_INVALID');
    await expect(h.rpc(a.user, 'create_room', ['再建一个','public'])).rejects.toThrow('ROOM_LIMIT');
    const opened = await h.rpc(a.user, 'set_room_visibility', [room.id,'public','晨读小组']);
    expect(opened.name).toBe('晨读小组'); expect((await h.rpc(b.user, 'list_open_rooms')).length).toBe(2);
  });

  it('validates Unicode nicknames and avatars and isolates private records by RLS', async () => {
    const a = await seated(1); const b = await reader(2);
    expect(await h.rpc(a.user, 'update_profile', ['读书🦊','bear'])).toMatchObject({nickname:'读书🦊',avatar:'bear',totalSeconds:0});
    await expect(h.rpc(a.user, 'update_profile', [' '.repeat(2),'fox'])).rejects.toThrow('INVALID_NICKNAME');
    await expect(h.rpc(a.user, 'update_profile', ['读者','owl'])).rejects.toThrow('INVALID_AVATAR');
    expect(await h.as(b.user, 'select id from public.profiles')).toEqual([{id:b.user}]);
    expect(await h.as(b.user, 'select id from public.reading_visits')).toEqual([]);
    await expect(h.as(b.user, "update public.profiles set nickname='伪造' where id=$1", [a.user])).rejects.toThrow();
    await expect(h.as(a.user, 'select reading_private.credit_interval($1,1,clock_timestamp(),clock_timestamp())',[a.snapshot.visit.id])).rejects.toThrow();
  });

  it('authorizes private room topics and restricts broadcasts to page turns from valid seats', async () => {
    const a = await seated(); const b = await reader(2);
    expect((await h.db.query<{event:string}>('select event from realtime.messages')).rows.map(x=>x.event)).toContain('snapshot_changed');
    const count = Number((await h.db.query<{n:string}>('select count(*) as n from realtime.messages')).rows[0].n);
    await h.command(a.user, a.snapshot.visit, 'heartbeat');
    expect(Number((await h.db.query<{n:string}>('select count(*) as n from realtime.messages')).rows[0].n)).toBe(count);
    const messages = await h.as(b.user, 'select event from realtime.messages'); expect(messages.length).toBeGreaterThan(0);
    await expect(h.as(b.user,"insert into realtime.messages(topic,extension,event,payload) values ($1,'broadcast','page_turn','{}')",[`room:${PUBLIC_ROOM}`])).rejects.toThrow();
    // Realtime INSERT authorization is cached, so client Broadcast writing must be disabled.
    await expect(h.as(a.user,"insert into realtime.messages(topic,extension,event,payload) values ($1,'broadcast','page_turn','{}')",[`room:${PUBLIC_ROOM}`])).rejects.toThrow();
    await h.rpc(a.user,'page_turn',[a.snapshot.visit.id,a.snapshot.visit.epoch]);
    expect((await h.db.query<{event:string}>('select event from realtime.messages order by id desc limit 1')).rows[0].event).toBe('page_turn');
    await expect(h.rpc(b.user,'page_turn',[a.snapshot.visit.id,a.snapshot.visit.epoch])).rejects.toThrow('FORBIDDEN');
    await expect(h.as(a.user,"insert into realtime.messages(topic,extension,event,payload) values ($1,'broadcast','snapshot_changed','{}')",[`room:${PUBLIC_ROOM}`])).rejects.toThrow();
    expect(await h.as(b.user,"select event from realtime.messages where topic=$1",[`room:${a.bootstrap.soloRoomId}`])).toEqual([]);
  });

  it('does not disclose old private snapshots through retry receipts after invitation revocation',async()=>{
    const owner=await reader(1); const guest=await reader(2);
    const room=await h.rpc(owner.user,'create_room',['晚读','invite']); const invite=await h.rpc(owner.user,'rotate_invite',[room.id]);
    const joined=await h.rpc(guest.user,'join_session',[room.id,CLIENT_A,invite]);
    const beat=await h.command(guest.user,joined.visit,'heartbeat');
    await h.rpc(owner.user,'revoke_invite',[room.id]);
    await expect(h.command(guest.user,joined.visit,'heartbeat')).rejects.toThrow('INVITE_INVALID');
    const left=await h.command(guest.user,beat.visit,'leave');
    expect(left.visit).toBeNull(); expect(left.seats).toEqual([]); expect(left.room.name).toBe('');
    expect(await h.command(guest.user,beat.visit,'leave')).toEqual(left);
    expect(await h.as(guest.user,'select id from public.rooms where id=$1',[room.id])).toEqual([]);
  });

  it('prevents simultaneous active visits and seat ownership even for two low-level writers',async()=>{
    const a=await seated(1); const b=await reader(2);
    await expect(h.db.query('insert into public.reading_visits(user_id,room_id,seat_no,client_id) values($1,$2,2,$3)',[a.user,PUBLIC_ROOM,CLIENT_B])).rejects.toThrow('reading_visits_one_active_user');
    await expect(h.db.query('insert into public.reading_visits(user_id,room_id,seat_no,client_id) values($1,$2,1,$3)',[b.user,PUBLIC_ROOM,CLIENT_B])).rejects.toThrow('reading_visits_one_active_seat');
  });

  it('cannot use heartbeat activity, rest, or resume to bypass the idle prompt',async()=>{
    const a=await seated();
    await h.db.query("update public.reading_visits set last_activity_at=clock_timestamp()-interval '121 minutes' where id=$1",[a.snapshot.visit.id]);
    let snap=await h.command(a.user,a.snapshot.visit,'heartbeat',null,true); expect(snap.visit.state).toBe('prompt');
    snap=await h.command(a.user,snap.visit,'rest',null,true); expect(snap.visit.state).toBe('prompt');
    snap=await h.command(a.user,snap.visit,'resume',null,true); expect(snap.visit.state).toBe('prompt');
    await h.age(snap.visit.id,15);
    const confirmed=await h.command(a.user,snap.visit,'confirm',null,true); expect(confirmed.visit.state).toBe('reading'); expect(confirmed.visit.seconds).toBe(snap.visit.seconds);
  });

  it('resumes rest without backfill and uses the same ledger for today, total, and rewards',async()=>{
    const a=await seated(); await h.age(a.snapshot.visit.id,15);
    const rest=await h.command(a.user,a.snapshot.visit,'rest'); await h.age(rest.visit.id,19);
    const resume=await h.command(a.user,rest.visit,'resume',null,true);
    expect(resume.visit.state).toBe('reading'); expect(resume.visit.seconds).toBe(rest.visit.seconds);
    await h.age(resume.visit.id,15); const beat=await h.command(a.user,resume.visit,'heartbeat');
    const summary=await h.rpc(a.user,'reading_summary');
    expect(summary.totalSeconds).toBe(beat.visit.seconds); expect(summary.todaySeconds).toBe(beat.visit.seconds); expect(summary.days[0].seconds).toBe(beat.visit.seconds);
    expect((await h.rpc(a.user,'bootstrap_profile')).profile.totalSeconds).toBe(beat.visit.seconds);
  });

  it('enforces server limits and exposes only a boolean anonymous readiness RPC',async()=>{
    const a=await seated();
    await h.db.query("update reading_private.rate_limits set requests=120 where user_id=$1 and action='command'",[a.user]);
    // Establish the persistent limiter row before reaching the ceiling.
    const beat=await h.command(a.user,a.snapshot.visit,'heartbeat');
    await h.db.query("update reading_private.rate_limits set requests=120 where user_id=$1 and action='command'",[a.user]);
    await expect(h.command(a.user,beat.visit,'heartbeat')).rejects.toThrow('RATE_LIMITED');
    await h.db.transaction(async tx=>{await tx.exec('set local role anon'); expect((await tx.query<{result:boolean}>('select public.service_ready() as result')).rows[0].result).toBe(true); await expect(tx.query('select public.reading_summary()')).rejects.toThrow();});
  });

  it('limits page turns to once per ten seconds and refuses resting, expired, or superseded visits',async()=>{
    const a=await seated(); const v=a.snapshot.visit;
    await h.rpc(a.user,'page_turn',[v.id,v.epoch]);
    await expect(h.rpc(a.user,'page_turn',[v.id,v.epoch])).rejects.toThrow('RATE_LIMITED');
    await h.db.query("update reading_private.rate_limits set window_at=clock_timestamp()-interval '11 seconds' where user_id=$1 and action='page_turn'",[a.user]);
    await h.rpc(a.user,'page_turn',[v.id,v.epoch]);
    const rest=await h.command(a.user,v,'rest'); await expect(h.rpc(a.user,'page_turn',[v.id,v.epoch])).rejects.toThrow();
    const resumed=await h.command(a.user,rest.visit,'resume');
    const taken=await h.rpc(a.user,'join_session',[PUBLIC_ROOM,CLIENT_B,null,true]);
    await expect(h.rpc(a.user,'page_turn',[resumed.visit.id,resumed.visit.epoch])).rejects.toThrow('STALE_EPOCH');
    await h.db.query("update public.reading_visits set lease_until=clock_timestamp()-interval '1 second' where id=$1",[taken.visit.id]);
    await expect(h.rpc(a.user,'page_turn',[taken.visit.id,taken.visit.epoch])).rejects.toThrow('VISIT_ENDED');
  });

  it('switches rooms without two active visits and keeps the source when the destination is full',async()=>{
    const a=await seated(1); const b=await reader(2); const target=await h.rpc(b.user,'create_room',['白天共读','public']);
    for(let i=3;i<=12;i++) await seated(i,target.id);
    await expect(h.rpc(a.user,'join_session',[target.id,CLIENT_B,null,true])).rejects.toThrow('ROOM_FULL');
    expect((await h.rpc(a.user,'room_snapshot',[PUBLIC_ROOM])).visit.id).toBe(a.snapshot.visit.id);
    const solo=await h.rpc(a.user,'join_session',[a.bootstrap.soloRoomId,CLIENT_B,null,true]);
    expect(solo.visit.id).not.toBe(a.snapshot.visit.id); expect(solo.room.occupied).toBe(1);
    expect((await h.rpc(a.user,'room_snapshot',[PUBLIC_ROOM])).seats).toHaveLength(0);
    await expect(h.command(a.user,a.snapshot.visit,'heartbeat')).rejects.toThrow('VISIT_ENDED');
  });

  it('caps confirmed ledger intervals at twenty seconds and makes midnight splitting retry safe',async()=>{
    const a=await seated(); const id=a.snapshot.visit.id;
    await h.db.query("select reading_private.credit_interval($1,11,'2026-09-28T15:59:50Z','2026-09-28T16:00:10Z')",[id]);
    await h.db.query("select reading_private.credit_interval($1,11,'2026-09-28T15:59:50Z','2026-09-28T16:00:10Z')",[id]);
    await h.db.query("select reading_private.credit_interval($1,12,'2026-09-28T16:00:10Z','2026-09-28T16:00:30.001Z')",[id]);
    const sum=await h.rpc(a.user,'reading_summary'); expect(sum.totalSeconds).toBe(20);
    expect(sum.days).toEqual([{day:'2026-09-29',seconds:10},{day:'2026-09-28',seconds:10}]);
  });

  it('keeps Presence informational and guards invitation topic membership after rotation',async()=>{
    const a=await reader(1); const b=await reader(2); const room=await h.rpc(a.user,'create_room',['书友','invite']);
    const invite=await h.rpc(a.user,'rotate_invite',[room.id]); await h.rpc(b.user,'room_snapshot',[room.id,invite]);
    await h.as(b.user,"insert into realtime.messages(topic,extension,event,payload) values($1,'presence',null,'{\"seatNo\":1}')",[`room:${room.id}`]);
    expect((await h.rpc(b.user,'room_snapshot',[room.id])).room.occupied).toBe(0);
    await h.rpc(a.user,'rotate_invite',[room.id]);
    expect(await h.as(b.user,'select event from realtime.messages where topic=$1',[`room:${room.id}`])).toEqual([]);
    await expect(h.as(b.user,"insert into realtime.messages(topic,extension,event,payload) values($1,'presence',null,'{}')",[`room:${room.id}`])).rejects.toThrow();
  });

  it('reapplies the migration without removing profiles, ledger, seats or seed rooms', async () => {
    const a = await seated(); await h.age(a.snapshot.visit.id,15); const beat=await h.command(a.user,a.snapshot.visit,'heartbeat');
    await h.apply();
    expect((await h.rpc(a.user,'room_snapshot',[PUBLIC_ROOM])).visit.id).toBe(beat.visit.id);
    expect((await h.rpc(a.user,'reading_summary')).totalSeconds).toBe(beat.visit.seconds);
    expect((await h.rpc(a.user,'list_open_rooms')).filter((r:any)=>r.id===PUBLIC_ROOM)).toHaveLength(1);
  });
});
