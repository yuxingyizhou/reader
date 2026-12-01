import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
const upstreamRequests:Record<string,any>[]=[];
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',slug='',owner='',id='';
const call=(path:string,method='GET',body?:unknown,origin='http://localhost')=>h.fetch('http://localhost'+path,{method,headers:{cookie,origin,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
beforeAll(async()=>{
 h=await createHarness({readerEnabled:true,outbound:async request=>{if(new URL(request.url).hostname!=='api.typesafe.ai')return new Response('',{status:404});upstreamRequests.push(await request.json() as any);return Response.json({answers:{recommendation:{type:'choice',probabilities:{b0:0.9,foreign:0.8}}}});}});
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
 const publicData=await (await h.fetch(`http://localhost/api/public/library/${slug}`)).json() as any;expect(publicData.books[0].coverUrl).toBe(`/api/public/library/${slug}/covers/0`);expect(JSON.stringify(publicData)).not.toMatch(/object_key|user_id|entryIds|amber|completedDate|status/);
 const cover=await h.fetch(`http://localhost/api/public/library/${slug}/covers/0`);expect(cover.status).toBe(200);expect(cover.headers.get('cache-control')).toContain('no-store');
 await h.db.prepare('UPDATE user SET banned=1 WHERE id=?').bind(owner).run();expect((await h.fetch(`http://localhost/api/public/library/${slug}/covers/0`)).status).toBe(404);await h.db.prepare('UPDATE user SET banned=0 WHERE id=?').bind(owner).run();
 await call('/api/library/publications','DELETE',{expectedRevision:1});expect((await h.fetch(`http://localhost/api/public/library/${slug}`)).status).toBe(404);expect((await h.fetch(`http://localhost/api/public/library/${slug}/covers/0`)).status).toBe(404);
});
it('stores owner Jev secrets encrypted and guards revisions/origin/deletion',async()=>{
 const before=await (await call('/api/library/jev')).json() as any;expect(before.configured).toBe(false);expect(before.encryptionReady).toBe(true);
 const value=crypto.randomUUID(),patch={apiKey:value,enabled:true,publicEnabled:false,expectedRevision:0};
 expect((await call('/api/library/jev','PATCH',patch,'https://evil.example')).status).toBe(403);
 const saved=await call('/api/library/jev','PATCH',patch);expect(saved.status,await saved.clone().text()).toBe(200);const settings=await saved.json() as any;expect(settings.configured).toBe(true);expect(settings.revision).toBe(1);expect(JSON.stringify(settings)).not.toMatch(/credential|apiKey/);expect(JSON.stringify(settings)).not.toContain(value);
 const stored=await h.db.prepare('SELECT credential FROM library_jev_settings WHERE owner_id=?').bind(owner).first('credential') as string;expect(stored).not.toContain(value);expect(JSON.parse(stored).mode).toBe('derived');
 expect((await call('/api/library/jev','PATCH',{expectedRevision:0,enabled:false})).status).toBe(409);
 expect((await call('/api/library/jev','PATCH',{expectedRevision:1,dailyLimit:101})).status).toBe(400);
 const removed=await (await call('/api/library/jev','DELETE',{expectedRevision:1})).json() as any;expect(removed.configured).toBe(false);expect(removed.enabled).toBe(false);expect(removed.revision).toBe(2);
});
it('returns live private matches through the provider without sending private identifiers',async()=>{
 const previous=await (await call('/api/library/jev')).json() as any;expect((await call('/api/library/jev','PATCH',{apiKey:crypto.randomUUID(),enabled:true,expectedRevision:previous.revision})).status).toBe(200);
 const response=await call('/api/library/search','POST',{query:'中文主题'});expect(response.status,await response.clone().text()).toBe(200);const result=await response.json() as any;expect(result).toEqual({mode:'live',results:[{entryId:id,score:0.9}]});expect(JSON.stringify(upstreamRequests.at(-1))).not.toContain(id);expect(JSON.stringify(upstreamRequests.at(-1))).not.toContain(owner);expect(upstreamRequests.at(-1)?.state.reader_request).toBe('中文主题');
});
it('sanitizes legacy snapshots and requires confirmation to reenable sharing',async()=>{
 const previous=await (await call('/api/library/publications')).json() as any;expect(previous.selection.entryIds).toEqual([id]);
 expect((await call('/api/library/publications','PATCH',{enabled:true,expectedRevision:previous.revision})).status).toBe(400);
 expect((await call('/api/library/publications','PATCH',{enabled:true,expectedRevision:previous.revision,confirmed:true})).status).toBe(200);
 await h.db.prepare('UPDATE library_publications SET snapshot_json=? WHERE owner_id=?').bind(JSON.stringify({version:1,books:[{title:'Public',author:'Author',rating:5,status:'read',completedDate:'2024-01-01',amber:{secret:1},seconds:900,id:'private-id',readingRecords:['secret']}],content:[],records:['secret']}),owner).run();
 const result=await (await h.fetch(`http://localhost/api/public/library/${slug}`)).json() as any;expect(result.books[0].rating).toBe(5);expect(JSON.stringify(result)).not.toMatch(/status|completedDate|amber|seconds|private-id|records|secret/i);
 const current=await (await call('/api/library/publications')).json() as any;expect((await call('/api/library/publications','PATCH',{enabled:false,expectedRevision:current.revision})).status).toBe(200);expect((await h.fetch(`http://localhost/api/public/library/${slug}`)).status).toBe(404);
});
it('reserves one owner budget across public/private and rejects late results after revoke',async()=>{
 const {reserveJev,finishJev}=await import('../../src/server/cloudflare/library/jev');const bindings=await h.mf.getBindings();const env={...bindings,DB:h.db} as any;
 const settings=await (await call('/api/library/jev')).json() as any;expect((await call('/api/library/jev','PATCH',{apiKey:crypto.randomUUID(),enabled:true,publicEnabled:true,dailyLimit:3,expectedRevision:settings.revision})).status).toBe(200);
 const previous=await (await call('/api/library/publications')).json() as any;expect((await call('/api/library/publications','PATCH',{enabled:true,expectedRevision:previous.revision,confirmed:true})).status).toBe(200);
 const live=await call(`/api/public/library/${slug}/recommend`,'POST',{query:'中文主题'});expect(live.status,await live.clone().text()).toBe(200);expect((await live.json() as any).results).toEqual([{index:0,score:0.9}]);const payload=JSON.stringify(upstreamRequests.at(-1));expect(payload).not.toMatch(/amber|completedDate|seconds|private-id|secret/);expect(payload).toContain('Public');
 const reserved=await reserveJev(env,null,slug,{query:'中文主题'},Date.now());expect(reserved.candidates[0].id).toBe('0');expect(JSON.stringify(reserved.candidates)).not.toMatch(/amber|completedDate|seconds|private-id|secret/);
 const sessionId=await h.db.prepare('SELECT id FROM session WHERE userId=? LIMIT 1').bind(owner).first('id') as string;
 await expect(reserveJev(env,{userId:owner,sessionId,isAnonymous:false,role:'admin'},null,{query:'中文主题'},Date.now())).rejects.toThrow('JEV_DAILY_LIMIT');
 const current=await (await call('/api/library/publications')).json() as any;await call('/api/library/publications','PATCH',{enabled:false,expectedRevision:current.revision});await expect(finishJev(env,reserved,[{id:'0',score:0.9}])).rejects.toThrow('JEV_REVOKED');
});
it('rejects an in-flight recommendation when its owner changes Jev permission',async()=>{
 const {reserveJev,finishJev}=await import('../../src/server/cloudflare/library/jev');const env={...await h.mf.getBindings(),DB:h.db} as any;
 const previous=await (await call('/api/library/publications')).json() as any;expect((await call('/api/library/publications','PATCH',{enabled:true,expectedRevision:previous.revision,confirmed:true})).status).toBe(200);
 const reserved=await reserveJev(env,null,slug,{query:'中文主题'},Date.now()+86400000);
 const config=await (await call('/api/library/jev')).json() as any;expect((await call('/api/library/jev','PATCH',{publicEnabled:false,expectedRevision:config.revision})).status).toBe(200);
 await expect(finishJev(env,reserved,[{id:'0',score:0.9}])).rejects.toThrow('JEV_REVOKED');
});
it('publishes all visible books and only opted-in public sections under one stable link',async()=>{
 const path='/api/library/publications';
 const previous=await (await call(path)).json() as any;
 const book=await call('/api/rpc','POST',{method:'add_shelf_entry',args:{p_metadata:{title:'第二本藏书',author:'另一位作者'},p_status:'want'}});
 const otherId=((await book.json()) as any).data.id;
 const current=await (await call(`/api/library/entries/${id}/details`)).json() as any;
 expect((await call(`/api/library/entries/${id}/details`,'PATCH',{expectedRevision:current.revision,completedDate:'2026-04-20'})).status).toBe(200);
 expect((await call('/api/library/content','POST',{kind:'article',title:'公开文章',sourceUrl:'https://private.example/article',description:'private article note',requestId:crypto.randomUUID()})).status).toBe(200);
 expect((await call('/api/library/content','POST',{kind:'newsletter',title:'公开订阅',sourceUrl:'https://private.example/rss',requestId:crypto.randomUUID()})).status).toBe(200);
 const guest=()=>h.fetch('http://localhost/api/public/library/'+previous.slug);
 const change=(enabled:boolean,scope:{articles:boolean;subscriptions:boolean;reading:boolean},expectedRevision:number,confirmed=enabled)=>
  call(path,'POST',{enabled,scope,expectedRevision,confirmed});
 const optional={articles:false,subscriptions:false,reading:false};
 expect((await change(true,optional,previous.revision,false)).status).toBe(400);
 const first=await change(true,optional,previous.revision);
 expect(first.status,await first.clone().text()).toBe(200);
 const saved=await first.json() as any;
 expect(saved.slug).toBe(previous.slug);
 const booksOnly=await (await guest()).json() as any;
 expect(booksOnly.books.map((item:{title:string})=>item.title)).toEqual(expect.arrayContaining(['公开测试','第二本藏书']));
 expect(booksOnly.content).toEqual([]);
 expect(booksOnly.reading).toBeUndefined();
 expect(booksOnly.books.every((item:{rating?:number})=>item.rating===undefined)).toBe(true);
 const next=await change(true,{articles:true,subscriptions:false,reading:true},saved.revision);
 expect(next.status,await next.clone().text()).toBe(200);
 const all=await (await guest()).json() as any;
 expect(all.content.map((item:{kind:string})=>item.kind)).toEqual(['article']);
 expect(all.reading.years).toEqual([{year:2026,count:1}]);
 expect(all.reading.fiveStarBookIndexes.map((index:number)=>all.books[index].title)).toEqual(['公开测试']);
 expect(JSON.stringify(all)).not.toMatch(/private.example|private article note|2026-04-20|entryIds|sourceUrl|userId|seconds/);
 expect(JSON.stringify(all)).not.toContain(otherId);
 const subs=await change(true,{articles:false,subscriptions:true,reading:false},saved.revision+1);
 expect(subs.status).toBe(200);
 const subscriptionsOnly=await (await guest()).json() as any;
 expect(subscriptionsOnly.content.map((item:{kind:string})=>item.kind)).toEqual(['newsletter']);
 expect(subscriptionsOnly.reading).toBeUndefined();
 expect((await change(false,optional,saved.revision+2)).status).toBe(200);
 expect((await guest()).status).toBe(404);
 expect((await h.fetch('http://localhost/api/public/library/'+previous.slug+'/covers/0')).status).toBe(404);
 expect((await change(true,optional,saved.revision+2)).status).toBe(409);
});

it('rejects a transaction held across session revocation even without a business-version change',async()=>{
 const {libraryMutate}=await import('../../src/server/cloudflare/library/service');const session=await h.db.prepare('SELECT id FROM session WHERE userId=? LIMIT 1').bind(owner).first('id') as string;
 let release!:()=>void,reached!:()=>void;const gate=new Promise<void>(r=>release=r),captured=new Promise<void>(r=>reached=r);
 const db={prepare:h.db.prepare.bind(h.db),batch:async(statements:D1PreparedStatement[])=>{reached();await gate;return h.db.batch(statements);}} as D1Database;
 const pending=libraryMutate(db,{userId:owner,sessionId:session,isAnonymous:false,role:'admin'},'content.create','',{requestId:'real-revocation',kind:'article',title:'must not survive revoked session'},Date.now(),true).then(()=>null,e=>e);
 await captured;await h.db.prepare('DELETE FROM session WHERE id=?').bind(session).run();release();expect((await pending)?.message).toContain('UNAUTHENTICATED');
 expect(await h.db.prepare("SELECT COUNT(*) n FROM library_content_items WHERE title='must not survive revoked session'").first('n')).toBe(0);
});
