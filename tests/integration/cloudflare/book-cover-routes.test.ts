import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
it('revalidates a saved cover without retransferring it and still checks access',async()=>{
 await processNext();
 const first=await call(entry.localCoverUrl,owner);
 const etag=first.headers.get('etag');
 expect(etag).toBeTruthy();
 const cached=(cookie:string)=>h.fetch('http://localhost'+entry.localCoverUrl,{headers:{cookie,'if-none-match':etag!}});
 const repeat=await cached(owner);
 expect(repeat.status).toBe(304);
 expect(await repeat.text()).toBe('');
 expect((await cached(foreign)).status).toBe(404);
 expect((await cached('')).status).toBe(401);
});
const slowCover='https://covers.openlibrary.org/b/id/12999-L.jpg';
let slowCoverFetches=0;

it('returns the new same-origin cover when editing a previously missing source',async()=>{
 const meta={title:'祥瑞：王莽和他的时代',author:'张向荣',intro:null,isbn:null,sourceUrl:null,coverUrl:null};
 const created=await rpc('add_shelf_entry',{p_metadata:meta,p_status:'want'});
 expect(created.localCoverUrl).toBeNull();
 const updated=await rpc('update_shelf_entry',{p_entry_id:created.id,p_status:'want',p_metadata:{...meta,isbn:'9787208172036',coverUrl:'https://pic1.jisuapi.cn/isbn/upload/54/948553bc6b0f8f.jpg'}});
 expect(updated.localCoverUrl).toMatch(/^\/api\/book-covers\//);
 await processNext();
 expect((await call(updated.localCoverUrl,owner)).status).toBe(200);
 await rpc('delete_shelf_entries',{p_entry_ids:[created.id]});
});
it('serves concurrent cover views from one download',async()=>{
 const created=await rpc('add_shelf_entry',{p_status:'want',p_metadata:{title:'并发封面',author:'样书作者',coverUrl:slowCover}});
 const states=()=>call('/api/book-covers/states?id='+created.id,owner).then(r=>r.json());
 expect((await call(created.localCoverUrl,owner)).status).toBe(404);
 expect(slowCoverFetches).toBe(0);
 expect(await states()).toEqual(['pending']);
 await processNext();
 expect(await states()).toEqual(['ready']);
 const images=await Promise.all([call(created.localCoverUrl,owner),call(created.localCoverUrl,owner)]);
 expect(images.map(image=>image.status)).toEqual([200,200]);
 expect(slowCoverFetches).toBe(1);
 await rpc('delete_shelf_entries',{p_entry_ids:[created.id]});
});
let h:Awaited<ReturnType<typeof createHarness>>,admin='',owner='',foreign='',entry:any;
const capture=(r:any)=>r.headers.getSetCookie().map((v:string)=>v.split(';')[0]).find((v:string)=>v.startsWith('better-auth.session_token='))||'';
const call=(path:string,cookie=admin,data?:unknown,origin='http://localhost')=>h.fetch('http://localhost'+path,{method:data===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
const processNext=async()=>expect((await call('/api/admin/covers',admin,{action:'process'})).status).toBe(200);
const rpc=async(method:string,args={},cookie=owner)=>{const r=await call('/api/rpc',cookie,{method,args});expect(r.status,await r.clone().text()).toBe(200);return(await r.json() as any).data;};
beforeAll(async()=>{h=await createHarness({readerEnabled:true,outbound:async request=>{if(request.url===slowCover){slowCoverFetches++;await new Promise(resolve=>setTimeout(resolve,650));}return new Response(new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]),{headers:{'content-type':'image/png'}});}});await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','x-bootstrap-secret':'test-bootstrap-secret','content-type':'application/json'},body:JSON.stringify({email:'covers-admin@example.com',name:'Admin',password:'Covers-password-123'})});admin=capture(await call('/api/auth/sign-in/email','',{email:'covers-admin@example.com',password:'Covers-password-123'}));for(const email of ['covers-owner@example.com','covers-other@example.com']){expect((await call('/api/admin/users',admin,{email,name:'Reader',password:'Covers-password-123'})).status).toBe(201);const c=capture(await call('/api/auth/sign-in/email','',{email,password:'Covers-password-123'}));if(!owner)owner=c;else foreign=c;}await rpc('bootstrap_profile');entry=await rpc('add_shelf_entry',{p_metadata:{title:'私人封面',author:'私有作者',isbn:null,coverUrl:'https://covers.openlibrary.org/b/id/12-L.jpg',intro:null,sourceUrl:null},p_status:'want'});});afterAll(async()=>h?.dispose());
it('serves persisted covers only to their owner or administrator and exposes no third-party link for saved rows',async()=>{expect(entry.localCoverUrl).toMatch(/^\/api\/book-covers\/entries\//);expect((await call(entry.localCoverUrl,'')).status).toBe(401);expect((await call(entry.localCoverUrl,foreign)).status).toBe(404);const image=await call(entry.localCoverUrl,owner);expect(image.status,await image.clone().text()).toBe(200);expect(image.headers.get('cache-control')).toMatch(/private.*no-cache/);expect(image.headers.get('content-type')).toBe('image/png');expect((await call(entry.localCoverUrl,admin)).status).toBe(200);});
it('guards management, confirms deletion and does not re-download deleted covers from one-click backfill',async()=>{expect((await call('/api/admin/covers',owner)).status).toBe(403);expect((await call('/api/admin/covers',admin,{action:'queue'},'https://attacker.invalid')).status).toBe(403);const listing=await(await call('/api/admin/covers')).json() as any;expect(listing.items[0].title).toBe('私人封面');const path='/api/admin/covers/'+encodeURIComponent(entry.id);expect((await call(path,admin,{action:'delete',confirmation:'wrong'})).status).toBe(400);expect((await call(path,admin,{action:'delete',confirmation:'私人封面'})).status).toBe(200);expect((await call(entry.localCoverUrl,owner)).status).toBe(404);await call('/api/admin/covers',admin,{action:'queue'});await call('/api/admin/covers',admin,{action:'process'});expect((await call(entry.localCoverUrl,owner)).status).toBe(404);const shelf=await rpc('get_personal_shelf_entry',{p_entry_id:entry.id});expect(shelf.localCoverUrl).toBeNull();expect(shelf.coverUrl).toContain('covers.openlibrary.org');});
it('supports explicit restore, private list pagination/search and deletes assets with their parent',async()=>{const path='/api/admin/covers/'+encodeURIComponent(entry.id);expect((await call(path,admin,{action:'retry'})).status).toBe(200);await call('/api/admin/covers',admin,{action:'process'});expect((await call(entry.localCoverUrl,owner)).status).toBe(200);expect((await(await call('/api/admin/covers?q=not-found&page=99')).json() as any).items).toHaveLength(0);await rpc('delete_shelf_entries',{p_entry_ids:[entry.id]});expect((await call(entry.localCoverUrl,admin)).status).toBe(404);});
