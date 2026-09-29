## Shared Interfaces
业务SQL约定以docs/contracts.md为实施合同；类型在src/lib/types.ts。所有RPC结果采用camelCase JSON。
- bootstrap_profile(p_nickname text default null) -> {profile:{id,nickname,avatar,totalSeconds},soloRoomId}
- list_open_rooms() -> Room[]; create_room(p_name text,p_visibility text) -> Room
- list_my_rooms() -> Room[]（当前auth.uid()拥有的capacity=10共读房，包含public/invite，退出后仍返回；不包含单人房、系统房或他人的房间，仅authenticated可执行）
- room_snapshot(p_room_id uuid,p_invite text default null) -> Snapshot
- join_session(p_room_id uuid,p_client_id uuid,p_invite text default null,p_takeover bool default false) -> Snapshot（包含当前visit）
- reading_command(p_visit_id uuid,p_epoch uuid,p_seq integer,p_action text,p_seat_no integer default null,p_activity bool default false) -> Snapshot（leave时visit=null并保留visitSeconds）
- update_profile(p_nickname text,p_avatar text) -> Profile; reading_summary() -> Summary
- rotate_invite(p_room_id uuid) -> text; revoke_invite(p_room_id uuid) -> void; set_room_visibility(p_room_id uuid,p_visibility text,p_name text) -> Room
Snapshot={room:Room,seats:Seat[],visit:Visit|null,serverNow:string,visitSeconds:number}; Seat={seatNo,userId,nickname,avatar,state,leaseUntil}; Visit={id,epoch,seq,seatNo,state,lastActivityAt,idlePromptAt,seconds}; Room={id,name,capacity,visibility,ownerId,occupied}; Summary={totalSeconds,todaySeconds,days:[{day,seconds}]}。
所有异常message使用领域码；访客也是authenticated。频道topic=room:<uuid>，数据库提交产生snapshot_changed；page_turn只通过验证访问与epoch的RPC发送，客户端不可直接广播。Presence不授予座位。

