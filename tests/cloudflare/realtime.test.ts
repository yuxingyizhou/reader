import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='';
const request=(path:string,body?:unknown)=>h.fetch(`http://localhost${path}`,{method:body===undefined?'GET':'POST',headers:{origin:'http://localhost',cookie,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const rpc=async(method:string,args={})=>{const r=await request('/api/rpc',{method,args});expect(r.status,await r.clone().text()).toBe(200);return (await r.json() as any).data;};
const connect=(room:string,origin='http://localhost',session=cookie)=>h.fetch(`http://localhost/api/ws/rooms/${room}`,{headers:{origin,cookie:session,upgrade:'websocket'}});
beforeAll(async()=>{h=await createHarness();const r=await request('/api/auth/sign-in/anonymous',{});cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;await rpc('bootstrap_profile');});
afterAll(async()=>{await h?.dispose();});
it('requires a cookie and exact Origin for a websocket',async()=>{
 expect((await connect('00000000-0000-4000-8000-000000000001','https://evil.example')).status).toBe(403);
 expect((await connect('00000000-0000-4000-8000-000000000001','http://localhost','')).status).toBe(401);
});
it('does not assign a seat on connection and emits only server-authorized hints',async()=>{
 const room='00000000-0000-4000-8000-000000000001';
 const response=await connect(room);expect(response.status).toBe(101);
 const socket=response.webSocket!;socket.accept();
 expect((await rpc('book_room_snapshot',{p_room_id:room})).seats).toHaveLength(0);
 const messages:string[]=[];socket.addEventListener('message',e=>messages.push(String(e.data)));
 await h.evict('reading-v1');
 socket.send(JSON.stringify({event:'snapshot_changed',seconds:18000}));
 const book=await rpc('add_book',{p_title:'真实书籍',p_author:'作者'});
 const joined=await rpc('join_book_session',{p_room_id:room,p_client_id:'socket-tab',p_book_id:book.id});
 await new Promise(r=>setTimeout(r,30));expect(messages.some(m=>m.includes('snapshot_changed'))).toBe(true);
 expect(messages.every(m=>!m.includes('seats')&&!m.includes('seconds'))).toBe(true);
 await rpc('finish_book_session',{p_visit_id:joined.visit.id,p_epoch:joined.visit.epoch,p_seq:1,p_body:''});
 const closed=new Promise<number>(r=>socket.addEventListener('close',e=>r(e.code),{once:true}));await request('/api/auth/sign-out',{});expect(await closed).toBe(1008);
});
it('revoking an invite closes an unseated viewer after hibernation',async()=>{
 const owner=await request('/api/auth/sign-in/anonymous',{});cookie=owner.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;await rpc('bootstrap_profile');
 const room=await rpc('create_room',{p_name:'邀请测试',p_visibility:'invite'}),token=await rpc('rotate_invite',{p_room_id:room.id});const ownerCookie=cookie;
 cookie='';const guest=await request('/api/auth/sign-in/anonymous',{});cookie=guest.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;await rpc('bootstrap_profile');
 const response=await connect(`${room.id}?invite=${token}`);expect(response.status).toBe(101);const socket=response.webSocket!;socket.accept();
 const closed=new Promise<number>(r=>socket.addEventListener('close',e=>r(e.code),{once:true}));
 await h.evict('reading-v1');cookie=ownerCookie;await rpc('revoke_invite',{p_room_id:room.id});expect(await closed).toBe(1008);
});
