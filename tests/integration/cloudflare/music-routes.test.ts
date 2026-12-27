import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',other='',failSearch=false,wrongSong=false,holdLogin:Promise<void>|null=null,loginStarted:(()=>void)|null=null,holdQr:Promise<void>|null=null,qrStarted:(()=>void)|null=null;
const call=(path:string,input?:unknown,session=cookie,origin='http://localhost')=>h.fetch('http://localhost/api/music/netease/'+path,{method:input===undefined?'GET':'POST',headers:{cookie:session,origin,'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});
const capture=(r:any)=>r.headers.getSetCookie().map((x:string)=>x.split(';')[0]).filter((x:string)=>x.startsWith('better-auth.session_token=')).at(-1)||'';
beforeAll(async()=>{h=await createHarness({musicEnabled:true,outbound:async request=>{
 const p=new URL(request.url).pathname,data=await request.formData();
 if(p==='/login/qr/key')return Response.json({code:200,data:{unikey:'PRIVATE_KEY'}});
 if(p==='/login/qr/create'){const held=holdQr;holdQr=null;if(held){qrStarted?.();await held;}return Response.json({code:200,data:{qrimg:'data:image/png;base64,aGVsbG8='}});}
 if(p==='/login/qr/check')return Response.json({code:803,cookie:'PRIVATE_COOKIE',avatarUrl:'PRIVATE_AVATAR'});
 if(p==='/login/status'){loginStarted?.();if(holdLogin)await holdLogin;return Response.json({data:{profile:{userId:999999,nickname:'PRIVATE_NAME',email:'PRIVATE_EMAIL'}}});}
 if(p==='/user/playlist'){expect(data.get('cookie')).toBe('PRIVATE_COOKIE');expect(data.get('uid')).toBe('999999');return Response.json({code:200,playlist:[{id:1,name:'Playlist',creator:{nickname:'PRIVATE_NAME'},trackCount:3}]});}
 if(p==='/song/url/v1')return Response.json({code:200,data:[{level:data.get('level'),id:wrongSong?'999':data.get('id'),url:'https://m701.music.126.net/'+data.get('id')+'.mp3'}]});
 if(p==='/lyric'){
  expect(data.get('id')).toBe('12');
  expect(data.has('cookie')).toBe(false);
  return Response.json({code:200,lrc:{lyric:'[00:01.00]sample'},tlyric:{lyric:'[00:01]translation'}});
 }
 if(p==='/cloudsearch')return failSearch?new Response('private error',{status:404}):Response.json({code:200,result:{songs:[{id:12,name:'Piano',ar:[{name:'Artist'}],al:{name:'Album'},dt:120000,cookie:'PRIVATE_COOKIE'}],songCount:1}});
 return Response.json({code:200,data:[]});
 }});
 const bootstrap=await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','x-bootstrap-secret':'test-bootstrap-secret','content-type':'application/json'},body:JSON.stringify({email:'music@example.com',name:'music',password:'Music-password-123'})});expect(bootstrap.status).toBe(201);
 const login=await h.fetch('http://localhost/api/auth/sign-in/email',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:JSON.stringify({email:'music@example.com',password:'Music-password-123'})});cookie=capture(login);
 const guest=await h.fetch('http://localhost/api/auth/sign-in/anonymous',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:'{}'});other=capture(guest);
});afterAll(()=>h?.dispose());
it('requires a real account and rejects forged origin and credential fields',async()=>{expect((await call('qr',{},'')).status).toBe(401);expect((await call('qr',{},other)).status).toBe(403);expect((await call('qr',{},cookie,'https://evil.test')).status).toBe(403);expect((await call('search',{q:'piano',cookie:'FAKE'})).status).toBe(400);});
it('connects using private credentials without returning them',async()=>{const created=await call('qr',{});expect(created.status,await created.clone().text()).toBe(200);const q=await created.json() as any;expect(JSON.stringify(q)).not.toContain('PRIVATE_KEY');expect((await call('qr/check',{id:q.id},other)).status).toBe(403);const checked=await call('qr/check',{id:q.id});expect(checked.status,await checked.clone().text()).toBe(200);expect(await checked.json()).toEqual({state:'connected'});expect(checked.headers.get('set-cookie')).toBeNull();expect(await (await call('connection')).json()).toEqual({enabled:true,connected:true,binding:expect.any(String),requiresLogin:false});const lists=await call('playlists',{});expect(await lists.text()).not.toContain('PRIVATE_');});
it('serves only timed original lyrics to signed-in connected readers',async()=>{
 expect((await call('lyrics',{id:'12'},'')).status).toBe(401);
 expect((await call('lyrics',{id:'12'},other)).status).toBe(403);
 expect((await call('lyrics',{id:'invalid'})).status).toBe(400);
 expect(await (await call('lyrics',{id:'12'})).json()).toEqual({lines:[{ms:1000,text:'sample'}]});
});
it('reserves QR order before the upstream responds and disconnect cancels an in-flight creation',async()=>{
 let release!:()=>void,started!:()=>void;holdQr=new Promise(r=>release=r);const ready=new Promise<void>(r=>started=r);qrStarted=started;const old=call('qr',{});await ready;
 const current=await (await call('qr',{})).json() as any;expect((await call('qr/check',{id:current.id})).status).toBe(200);release();expect((await old).status).toBe(410);
 holdQr=new Promise(r=>release=r);const ready2=new Promise<void>(r=>started=r);qrStarted=started;const pending=call('qr',{});await ready2;expect((await call('disconnect',{})).status).toBe(200);release();expect((await pending).status).toBe(410);expect(await h.db.prepare('SELECT id FROM music_challenges').all()).toMatchObject({results:[]});
 // Restore the connected fixture for the following playlist/search test without consuming another QR generation.
 await h.db.prepare('INSERT INTO music_connections(user_id,sealed,updated_at) SELECT id,?,? FROM user WHERE email=?').bind(await (await import('../../../src/server/cloudflare/music/vault')).sealMusic(btoa('a'.repeat(32)),String(await h.db.prepare('SELECT id FROM user WHERE email=?').bind('music@example.com').first('id')),'connection',{cookie:'PRIVATE_COOKIE',uid:'999999'}),Date.now(),'music@example.com').run();
});
it('switches playback URLs and rejects a response belonging to another song',async()=>{
 expect((await call('playback',{id:'1',level:'unknown'})).status).toBe(400);const first=await call('playback',{id:'1'}),second=await call('playback',{id:'2',level:'lossless'});expect(first.status).toBe(200);expect(second.status).toBe(200);expect(await first.json()).toMatchObject({url:'https://m701.music.126.net/1.mp3'});expect(await second.json()).toMatchObject({level:'lossless',url:'https://m701.music.126.net/2.mp3'});
 wrongSong=true;const wrong=await call('playback',{id:'3'});expect(wrong.status).toBe(502);expect(await wrong.text()).toContain('MUSIC_PLAYBACK_MISMATCH');wrongSong=false;
});
it('sanitizes search, distinguishes 404 and disconnects',async()=>{const result=await call('search',{q:'piano'});expect(result.status).toBe(200);expect(await result.text()).not.toContain('PRIVATE_');failSearch=true;const failed=await call('search',{q:'piano'});expect(failed.status).toBe(502);expect(await failed.text()).toContain('MUSIC_UPSTREAM_NOT_FOUND');expect((await call('disconnect',{})).status).toBe(200);expect((await call('playlists',{})).status).toBe(409);});
it('does not block reading behind a slow upstream and rejects QR success arriving after logout',async()=>{
 const q=await (await call('qr',{})).json() as any;let release!:()=>void,started!:()=>void;holdLogin=new Promise(r=>release=r);const ready=new Promise<void>(r=>started=r);loginStarted=started;const late=call('qr/check',{id:q.id});await ready;
 const rpc=await h.fetch('http://localhost/api/rpc',{method:'POST',headers:{cookie,origin:'http://localhost','content-type':'application/json'},body:JSON.stringify({method:'bootstrap_profile',args:{}})});expect(rpc.status).toBe(200);
 const logout=await h.fetch('http://localhost/api/auth/sign-out',{method:'POST',headers:{cookie,origin:'http://localhost','content-type':'application/json'},body:'{}'});expect(logout.status).toBe(200);release();holdLogin=null;expect((await late).status).toBe(410);expect(await h.db.prepare('SELECT * FROM music_connections').all()).toMatchObject({results:[]});
});
