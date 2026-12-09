import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {bookIdentity} from '../../../src/server/cloudflare/catalog/books';
import {canonical} from '../../../src/server/cloudflare/receipts';

let h:Awaited<ReturnType<typeof createHarness>>,admin='',reader='',adminId='',readerId='';
const capture=(r:{headers:{getSetCookie:()=>string[]}})=>r.headers.getSetCookie().map(c=>c.split(';')[0]).filter(c=>c.startsWith('better-auth.session_token=')).at(-1)||'';
const call=(path:string,input?:unknown,cookie=admin,origin='http://localhost')=>h.fetch(`http://localhost${path}`,{method:input===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});
const rpc=async(method:string,args:Record<string,unknown>={},cookie=reader)=>{const r=await call('/api/rpc',{method,args},cookie);expect(r.status,await r.clone().text()).toBe(200);return (await r.json() as any).data;};
const book=async(id:string,title=id)=>h.db.prepare('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)').bind(id,title,'Writer',bookIdentity(title,'Writer'),1000).run();
const visit=async(id:string,user:string,bookId:string,started=1000,active=false,room='00000000-0000-4000-8000-000000000001')=>h.db.prepare("INSERT INTO reading_visits(id,user_id,room_id,book_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES(?,?,?,?,?,?,1,'reading',?,?,?,?,?,?)").bind(id,user,room,bookId,'tab','epoch',started,active?null:started+1000,started,started,active?Date.now()+45000:started+1000,active?0:600).run();
beforeAll(async()=>{
 h=await createHarness();
 const created=await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email:'admin@example.com',name:'Admin',password:'Admin-password-123'})});expect(created.status).toBe(201);adminId=(await created.json() as any).id;
 admin=capture(await call('/api/auth/sign-in/email',{email:'admin@example.com',password:'Admin-password-123'},''));
 const user=await call('/api/admin/users',{email:'reader@example.com',name:'Reader',password:'Reader-password-123'});expect(user.status).toBe(201);readerId=(await user.json() as any).id;
 reader=capture(await call('/api/auth/sign-in/email',{email:'reader@example.com',password:'Reader-password-123'},''));
 await rpc('bootstrap_profile');
});
afterAll(async()=>{await h?.dispose();});

it('pages catalog by the current reader latest use, keeps unused order stable and clamps pages',async()=>{
 for(let i=0;i<9;i++)await book(`catalog-${i}`,`Catalog ${i}`);
 await visit('recent-reader',readerId,'catalog-7',3000);
 await visit('older-reader',readerId,'catalog-8',2000);
 await visit('other-reader','someone-else','catalog-6',9000);
 // Picking a book counts as use even before the ten-minute credit threshold.
 await h.db.prepare('UPDATE reading_visits SET seconds=0 WHERE id=?').bind('recent-reader').run();
 const first=await rpc('catalog_books_page',{p_query:'Catalog',p_page:1});
 expect(first).toMatchObject({page:1,pages:2,total:9,pageSize:6});
 expect(first.items.map((b:any)=>b.id)).toEqual(['catalog-7','catalog-8','catalog-0','catalog-1','catalog-2','catalog-3']);
 const last=await rpc('catalog_books_page',{p_query:'Catalog',p_page:999});expect(last.page).toBe(2);expect(last.items.map((b:any)=>b.id)).toEqual(['catalog-4','catalog-5','catalog-6']);
 expect((await rpc('catalog_books',{p_query:'Catalog'})).map((b:any)=>b.id)).toEqual([...first.items,...last.items].map((b:any)=>b.id));
 expect(await rpc('catalog_books_page',{p_query:"';DROP TABLE books;--",p_page:999})).toMatchObject({items:[],page:1,pages:1,total:0,pageSize:6});
 const invalid=await call('/api/rpc',{method:'catalog_books_page',args:{p_page:1.5}},reader);expect(invalid.status).toBe(400);
});

it('requires administrator, same origin and exact confirmations for deletion',async()=>{
 await book('delete-guard','Deletion guard');
 expect((await call('/api/admin/books',undefined,reader)).status).toBe(403);
 expect((await call('/api/admin/books',undefined,'')).status).toBe(403);
 expect((await call('/api/admin/books/delete-guard/delete',{confirmation:'Deletion guard'},reader)).status).toBe(403);
 expect((await call(`/api/admin/users/${readerId}/delete`,{confirmation:'reader@example.com'},reader)).status).toBe(403);
 expect((await call('/api/admin/books/delete-guard/delete',{confirmation:'Deletion guard'},admin,'https://evil.example')).status).toBe(403);
 expect((await call(`/api/admin/users/${readerId}/delete`,{confirmation:'reader@example.com'},admin,'https://evil.example')).status).toBe(403);
 expect((await call('/api/admin/books/delete-guard/delete',{confirmation:'wrong'})).status).toBe(400);
 expect((await call(`/api/admin/users/${readerId}/delete`,{confirmation:'wrong'})).status).toBe(400);
 expect((await call(`/api/admin/users/${adminId}/delete`,{confirmation:'admin@example.com'})).status).toBe(409);
 await h.db.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt,role) VALUES('other-admin','Other admin','other-admin@example.com',1,0,0,'admin')").run();
 expect((await call('/api/admin/users/other-admin/delete',{confirmation:'other-admin@example.com'})).status).toBe(403);
 expect(await h.db.prepare('SELECT id FROM books WHERE id=?').bind('delete-guard').first()).not.toBeNull();
 const listed=await call('/api/admin/books?q=Deletion&page=999');expect(listed.status).toBe(200);expect(await listed.json()).toMatchObject({page:1,pages:1,pageSize:20,total:1,items:[{id:'delete-guard',title:'Deletion guard'}]});
 expect((await call('/api/admin/books/delete-guard/delete',{confirmation:'Deletion guard'})).status).toBe(200);
 expect(await (await call('/api/admin/books?q=Deletion&page=999')).json()).toMatchObject({items:[],page:1,pages:1,total:0});
});

it('blocks deletion during live reading and while an account switch is reserved',async()=>{
 await book('active-delete','Active delete');await visit('active-delete-visit',readerId,'active-delete',Date.now(),true);
 const blocked=await call('/api/admin/books/active-delete/delete',{confirmation:'Active delete'});expect(blocked.status).toBe(409);expect(await blocked.text()).toContain('ACTIVE_READING');
 const account=await call(`/api/admin/users/${readerId}/delete`,{confirmation:'reader@example.com'});expect(account.status).toBe(409);expect(await account.text()).toContain('ACTIVE_READING');
 await h.db.prepare('UPDATE reading_visits SET ended_at=?,lease_until=0 WHERE id=?').bind(Date.now(),'active-delete-visit').run();
 await h.db.prepare('INSERT INTO account_change_locks VALUES(?,?,?)').bind(readerId,'switch',Date.now()+60000).run();
 expect((await call(`/api/admin/users/${readerId}/delete`,{confirmation:'reader@example.com'})).status).toBe(409);
 await h.db.prepare('DELETE FROM account_change_locks WHERE user_id=?').bind(readerId).run();
 const owned=await h.db.prepare('SELECT id FROM rooms WHERE owner_id=?').bind(readerId).first<string>('id');
 await visit('owned-room-active','another-reader','active-delete',Date.now(),true,owned!);
 const occupied=await call(`/api/admin/users/${readerId}/delete`,{confirmation:'reader@example.com'});expect(occupied.status).toBe(409);expect(await occupied.text()).toContain('ACTIVE_READING');
 await h.db.prepare("UPDATE reading_visits SET ended_at=?,lease_until=0 WHERE id='owned-room-active'").bind(Date.now()).run();
});

it('rolls back all child deletions and audit entries when the final book deletion fails',async()=>{
 await book('atomic-book','Atomic book');await visit('atomic-visit',readerId,'atomic-book');
 await h.db.prepare('INSERT INTO reading_notes VALUES(?,?,?,?)').bind('atomic-visit',readerId,'Keep on failure',1000).run();
 await h.db.prepare("CREATE TRIGGER reject_admin_book_delete BEFORE DELETE ON books WHEN OLD.id='atomic-book' BEGIN SELECT RAISE(ABORT,'test rollback'); END").run();
 const r=await call('/api/admin/books/atomic-book/delete',{confirmation:'Atomic book'});expect(r.status).toBe(503);
 expect(await h.db.prepare("SELECT body FROM reading_notes WHERE visit_id='atomic-visit'").first('body')).toBe('Keep on failure');
 expect(await h.db.prepare("SELECT id FROM reading_visits WHERE id='atomic-visit'").first()).not.toBeNull();
 expect(await h.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE target_id='atomic-book'").first('n')).toBe(0);
 expect(await h.db.prepare("SELECT COUNT(*) n FROM mutation_guards").first('n')).toBe(0);
 await h.db.prepare('DROP TRIGGER reject_admin_book_delete').run();
});

it('serializes a book deletion racing a reader joining the book',async()=>{
 await book('race-book','Race book');
 const [joined,deleted]=await Promise.all([call('/api/rpc',{method:'join_book_session',args:{p_room_id:'00000000-0000-4000-8000-000000000001',p_client_id:'race-tab',p_book_id:'race-book'}},reader),call('/api/admin/books/race-book/delete',{confirmation:'Race book'})]);
 expect([joined.status,deleted.status]).not.toEqual([200,200]);
 if(joined.status===200){expect(deleted.status).toBe(409);const {data}=await joined.json() as any;await rpc('finish_book_session',{p_visit_id:data.visit.id,p_epoch:data.visit.epoch,p_seq:1,p_body:''});}
 else{expect(joined.status).toBe(404);expect(deleted.status).toBe(200);}
});

it('deletes a public book and all linked shelf, reading, discussion data atomically, preserving unrelated totals',async()=>{
 await book('purge-book','Purge book');await book('keep-book','Keep book');
 await visit('purge-visit',readerId,'purge-book',10000);await visit('keep-visit',readerId,'keep-book',20000);
 for(const [id,bid,start] of [['purge-visit','purge-book',10000],['keep-visit','keep-book',20000]] as const){
  await h.db.prepare('INSERT INTO reading_segments VALUES(?,?,?,?,?,?,?)').bind(`${id}:1`,id,readerId,bid,start,start+600000,600).run();
  await h.db.prepare('INSERT INTO book_totals VALUES(?,?,?)').bind(readerId,bid,600).run();
 }
 await h.db.prepare("INSERT INTO profiles(id,nickname,total_seconds) VALUES('second-reader','Second',1200)").run();
 for(const [id,bid,start] of [['second-purge','purge-book',10000],['second-keep','keep-book',20000]] as const){
  await visit(id,'second-reader',bid,start);
  await h.db.prepare('INSERT INTO reading_segments VALUES(?,?,?,?,?,?,?)').bind(`${id}:1`,id,'second-reader',bid,start,start+600000,600).run();
  await h.db.prepare('INSERT INTO book_totals VALUES(?,?,?)').bind('second-reader',bid,600).run();
 }
 await h.db.prepare('INSERT INTO reading_notes VALUES(?,?,?,?)').bind('purge-visit',readerId,'Private note',1000).run();
 await h.db.prepare('INSERT INTO reading_command_receipts VALUES(?,?,?,?,?,?)').bind('purge-visit','epoch',1,'{}','{}',1000).run();
 await h.db.prepare('INSERT INTO ambers VALUES(?,?,?)').bind(readerId,'purge-book',1000).run();
 await h.db.prepare('INSERT INTO anonymous_identities VALUES(?,?,?,?)').bind(readerId,'purge-book','alias-id','alias').run();
 await h.db.prepare("INSERT INTO discussion_posts VALUES('purge-post',?, 'purge-book',1,'summary','Public summary','',0,0,1000,1000)").bind(readerId).run();
 await h.db.prepare("INSERT INTO discussion_receipts VALUES(?,'purge-request','hash','purge-post')").bind(readerId).run();
 for(const [id,linked] of [['linked-shelf','purge-book'],['matching-shelf',null]] as const){await h.db.prepare("INSERT INTO shelf_entries(id,user_id,book_id,metadata,identity_key,status,source,added_at) VALUES(?,?,?,?,?,'read','manual',0)").bind(id,readerId,linked,JSON.stringify({title:'Purge book',author:'Writer'}),JSON.stringify(['purgebook','writer',null])).run();}
 await h.db.prepare("INSERT INTO shelf_entries(id,user_id,metadata,identity_key,status,source,added_at) VALUES('unrelated-private',?,?,?,'want','manual',0)").bind(readerId,JSON.stringify({title:'Private unrelated',author:'Writer'}),JSON.stringify(['privateunrelated','writer',null])).run();
 await h.db.prepare("INSERT INTO shelf_sources VALUES(?,'weread','purge-source','linked-shelf',100,1)").bind(readerId).run();
 await h.db.prepare("INSERT INTO weread_book_progress VALUES(?,'weread','purge-source','linked-shelf',700,100,'read',1000,null,1000)").bind(readerId).run();
 await h.db.prepare('INSERT INTO shelf_import_receipts VALUES(?,?,?,?,?)').bind(readerId,'cached','hash',JSON.stringify({items:[{id:'linked-shelf',bookId:'purge-book',title:'Purge book'},{id:'keep-shelf',bookId:'keep-book',title:'Keep book'}]}),1000).run();
 const r=await call('/api/admin/books/purge-book/delete',{confirmation:'Purge book'});expect(r.status,await r.clone().text()).toBe(200);
 for(const [table,field,id] of [['books','id','purge-book'],['reading_visits','id','purge-visit'],['reading_segments','visit_id','purge-visit'],['reading_notes','visit_id','purge-visit'],['reading_command_receipts','visit_id','purge-visit'],['book_totals','book_id','purge-book'],['ambers','book_id','purge-book'],['discussion_posts','id','purge-post'],['discussion_receipts','post_id','purge-post'],['anonymous_identities','book_id','purge-book'],['shelf_entries','id','linked-shelf'],['shelf_entries','id','matching-shelf'],['shelf_sources','entry_id','linked-shelf'],['weread_book_progress','entry_id','linked-shelf']])expect(await h.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${field}=?`).bind(id).first('n'),table).toBe(0);
 expect(await h.db.prepare('SELECT seconds FROM book_totals WHERE user_id=? AND book_id=?').bind(readerId,'keep-book').first('seconds')).toBe(600);
 expect(await h.db.prepare('SELECT total_seconds FROM profiles WHERE id=?').bind(readerId).first('total_seconds')).toBe(600);
 expect(await h.db.prepare("SELECT total_seconds FROM profiles WHERE id='second-reader'").first('total_seconds')).toBe(600);
 expect(await h.db.prepare("SELECT id FROM shelf_entries WHERE id='unrelated-private'").first()).not.toBeNull();
 const cached=await h.db.prepare('SELECT response FROM shelf_import_receipts WHERE user_id=?').bind(readerId).first<string>('response');expect(JSON.parse(cached!).items).toEqual([{id:'keep-shelf',bookId:'keep-book',title:'Keep book'}]);
 expect(await h.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE target_id='purge-book' AND action='delete_book'").first('n')).toBe(1);
});

it('permanently deletes an account, revokes cookies and cleans every personal relation while preserving other readers history',async()=>{
 const room=await h.db.prepare('SELECT id FROM rooms WHERE owner_id=?').bind(readerId).first<string>('id');
 await visit('foreign-history','remaining-reader','keep-book',30000,false,room!);
 await h.db.prepare('INSERT INTO room_permissions VALUES(?,?,?)').bind(room!,readerId,0).run();
 await h.db.prepare('INSERT INTO music_connections VALUES(?,?,?)').bind(readerId,'encrypted',1000).run();
 await h.db.prepare('INSERT INTO music_generations VALUES(?,?)').bind(readerId,'gen').run();
 await h.db.prepare('INSERT INTO verification VALUES(?,?,?,?,?,?)').bind('verify-delete','reader@example.com','value',9999999999999,0,0).run();
 await h.db.prepare("INSERT INTO rooms(id,name,capacity,visibility,owner_id,created_at) VALUES('owned-public-history','Secret owner room',2,'public',?,0)").bind(readerId).run();
 await visit('other-reader-receipt',adminId,'keep-book',40000,false,'owned-public-history');
 const payload=canonical({action:'heartbeat',seat:null,activity:false,note:null});
 const ack={room:{id:'owned-public-history',name:'Secret owner room',capacity:2,visibility:'public',ownerId:readerId,occupied:2},seats:[{seatNo:1,userId:readerId,nickname:'Deleted nickname',avatar:'fox',state:'reading',leaseUntil:new Date().toISOString()},{seatNo:2,userId:adminId,nickname:'Admin',avatar:'cat',state:'reading',leaseUntil:new Date().toISOString()}],visit:null,serverNow:new Date().toISOString(),visitSeconds:600,book:{id:'keep-book',title:'Keep book',author:'Writer'}};
 await h.db.prepare('INSERT INTO reading_command_receipts VALUES(?,?,?,?,?,?)').bind('other-reader-receipt','epoch',1,payload,JSON.stringify(ack),1000).run();
 const r=await call(`/api/admin/users/${readerId}/delete`,{confirmation:'reader@example.com'});expect(r.status,await r.clone().text()).toBe(200);
 expect(await (await call('/api/session',undefined,reader)).json()).toBeNull();
 for(const [table,field] of [['user','id'],['session','userId'],['account','userId'],['profiles','id'],['reading_visits','user_id'],['reading_segments','user_id'],['reading_notes','user_id'],['book_totals','user_id'],['daily_totals','user_id'],['ambers','user_id'],['shelf_entries','user_id'],['shelf_sources','user_id'],['shelf_import_receipts','user_id'],['weread_book_progress','user_id'],['discussion_posts','user_id'],['discussion_receipts','user_id'],['anonymous_identities','user_id'],['room_permissions','user_id'],['account_change_locks','user_id'],['music_connections','user_id'],['music_generations','user_id'],['music_challenges','user_id'],['rooms','owner_id']])expect(await h.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${field}=?`).bind(readerId).first('n'),table).toBe(0);
 expect(await h.db.prepare("SELECT id FROM verification WHERE identifier='reader@example.com'").first()).toBeNull();
 expect(await h.db.prepare("SELECT id FROM reading_visits WHERE id='foreign-history'").first()).not.toBeNull();
 expect(await h.db.prepare('SELECT owner_id FROM rooms WHERE id=?').bind(room).first('owner_id')).toBeNull();
 const replay=await rpc('reading_command',{p_visit_id:'other-reader-receipt',p_epoch:'epoch',p_seq:1,p_action:'heartbeat'},admin);
 expect(replay.seats.map((s:any)=>s.userId)).toEqual([adminId]);expect(replay.room).toMatchObject({ownerId:null,name:'共读书房',occupied:1});
 const stored=await h.db.prepare("SELECT ack FROM reading_command_receipts WHERE visit_id='other-reader-receipt'").first<string>('ack');
 for(const removed of [readerId,'Deleted nickname','Secret owner room'])expect(stored).not.toContain(removed);
 expect(await h.db.prepare("SELECT payload FROM reading_command_receipts WHERE visit_id='other-reader-receipt'").first('payload')).toBe(payload);
 expect(await h.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE target_id=? AND action='delete_user'").bind(readerId).first('n')).toBe(1);
 expect(await h.db.prepare('PRAGMA foreign_key_check').all()).toMatchObject({results:[]});
});
