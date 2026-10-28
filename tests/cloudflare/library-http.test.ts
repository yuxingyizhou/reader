import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',slug='',owner='',id='';
const call=(path:string,method='GET',body?:unknown,origin='http://localhost')=>h.fetch('http://localhost'+path,{method,headers:{cookie,origin,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
beforeAll(async()=>{
 h=await createHarness({readerEnabled:true});
 const email=`${crypto.randomUUID()}@example.test`,password=crypto.randomUUID();
 const bindings=await h.mf.getBindings();
 await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-bootstrap-secret':String(bindings.ADMIN_BOOTSTRAP_SECRET)},body:JSON.stringify({email,name:'Library',password})});
 const r=await call('/api/auth/sign-in/email','POST',{email,password});cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))||'';
 owner=((await (await call('/api/session')).json()) as any).user.id;
});afterAll(async()=>h?.dispose());
it('runs real authenticated private library routes and rejects cross-origin writes',async()=>{
 const r=await call('/api/rpc','POST',{method:'add_shelf_entry',args:{p_metadata:{title:'公开测试',author:'作者',intro:'私人正文'},p_status:'read'}});id=((await r.json()) as any).data.id;
 expect((await call('/api/library/overview')).status).toBe(200);
 expect((await call(`/api/library/entries/${id}/details`,'PATCH',{expectedRevision:0,rating:5},'https://evil.example')).status).toBe(403);
 expect((await call(`/api/library/entries/${id}/details`,'PATCH',{expectedRevision:0,rating:5})).status).toBe(200);
 expect((await call('/api/library/search','POST',{query:'test'})).status).toBe(503);
});
it('serves published covers only under current live publication, including after revoke and account ban',async()=>{
 const selection={entryIds:[id],contentIds:[],fields:['rating']};
 const pub=await call('/api/library/publications','POST',{...selection,expectedRevision:0,confirmed:true});expect(pub.status,await pub.clone().text()).toBe(200);slug=((await pub.json()) as any).slug;
 const dbrow=await h.db.prepare('SELECT * FROM library_publications WHERE owner_id=?').bind(owner).first() as any;
 await h.db.prepare("UPDATE book_covers SET state='ready',generation=7,object_key='covers/test',mime='image/png' WHERE entry_id=?").bind(id).run();
 const bucket=await h.mf.getR2Bucket('READER_FILES');await bucket.put('covers/test',new Uint8Array([137,80,78,71]));
 const publicData=await (await h.fetch(`http://localhost/api/public/library/${slug}`)).json() as any;expect(publicData.books[0].coverUrl).toBe(`/api/public/library/${slug}/covers/0`);expect(JSON.stringify(publicData)).not.toMatch(/intro|object_key|user_id|entryIds/);
 const cover=await h.fetch(`http://localhost/api/public/library/${slug}/covers/0`);expect(cover.status).toBe(200);expect(cover.headers.get('cache-control')).toContain('no-store');
 await h.db.prepare('UPDATE user SET banned=1 WHERE id=?').bind(owner).run();expect((await h.fetch(`http://localhost/api/public/library/${slug}/covers/0`)).status).toBe(404);await h.db.prepare('UPDATE user SET banned=0 WHERE id=?').bind(owner).run();
 await call('/api/library/publications','DELETE',{expectedRevision:1});expect((await h.fetch(`http://localhost/api/public/library/${slug}`)).status).toBe(404);expect((await h.fetch(`http://localhost/api/public/library/${slug}/covers/0`)).status).toBe(404);
});
it('rejects a transaction held across session revocation even without a business-version change',async()=>{
 const {libraryMutate}=await import('../../src/server/cloudflare/library/service');const session=await h.db.prepare('SELECT id FROM session WHERE userId=? LIMIT 1').bind(owner).first('id') as string;
 let release!:()=>void,reached!:()=>void;const gate=new Promise<void>(r=>release=r),captured=new Promise<void>(r=>reached=r);
 const db={prepare:h.db.prepare.bind(h.db),batch:async(statements:D1PreparedStatement[])=>{reached();await gate;return h.db.batch(statements);}} as D1Database;
 const pending=libraryMutate(db,{userId:owner,sessionId:session,isAnonymous:false,role:'admin'},'content.create','',{requestId:'real-revocation',kind:'article',title:'must not survive revoked session'},Date.now(),true).then(()=>null,e=>e);
 await captured;await h.db.prepare('DELETE FROM session WHERE id=?').bind(session).run();release();expect((await pending)?.message).toContain('UNAUTHENTICATED');
 expect(await h.db.prepare("SELECT COUNT(*) n FROM library_content_items WHERE title='must not survive revoked session'").first('n')).toBe(0);
});
