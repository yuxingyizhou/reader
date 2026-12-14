import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeShelf} from '../../../src/server/cloudflare/shelf/shelf';
import {executeReading,bootstrapProfile} from '../../../src/server/cloudflare/reading/reading';
import {executeBooks} from '../../../src/server/cloudflare/catalog/books';
import type {Actor,ApiRequest} from '../../../src/server/cloudflare/protocol';

let h:Awaited<ReturnType<typeof createHarness>>;
const actor:Actor={userId:'bulk-reader',sessionId:'bulk-session',role:'user',isAnonymous:false};
const metadata=(title:string,author='作者')=>({title,author,isbn:null,coverUrl:null,intro:null,sourceUrl:null});
const run=(method:string,args:Record<string,unknown>={},who=actor,now=1000)=>executeShelf(h.db,who,{method,args} as ApiRequest,now) as Promise<any>;
beforeAll(async()=>{h=await createHarness();await bootstrapProfile(h.db,actor,1000);});
afterAll(async()=>{await h?.dispose();});

it('resolves unlinked entries by canonical title/author, guards active reading, and clears surviving receipt reading fields',async()=>{
 const who={...actor,userId:'unlinked-reader'};await bootstrapProfile(h.db,who,1000);
 const e=await run('add_shelf_entry',{p_metadata:metadata('Exact Book','Author'),p_status:'want'},who);
 const book=await executeBooks(h.db,who,{method:'add_book',args:{p_title:'exact book',p_author:'author'}},1000) as any;
 const visit=await executeReading(h.db,who,{method:'join_book_session',args:{p_room_id:'00000000-0000-4000-8000-000000000001',p_client_id:'unlinked',p_book_id:book.id}},1000) as any;
 await expect(run('delete_shelf_entries',{p_entry_ids:[e.id]},who,2000)).rejects.toThrow('ACTIVE_READING');
 await executeReading(h.db,who,{method:'finish_book_session',args:{p_visit_id:visit.visit.id,p_epoch:visit.visit.epoch,p_seq:1,p_body:''}},2000);
 const twin=await run('add_shelf_entry',{p_metadata:metadata('exactbook','AUTHOR'),p_status:'want'},who);await run('register_shelf_book',{p_entry_id:twin.id},who);
 const untouched=await run('add_shelf_entry',{p_metadata:metadata('Exact Book','Different Author'),p_status:'read'},who);
 const response={items:[{...(await run('get_personal_shelf_entry',{p_entry_id:twin.id},who)),seconds:18000,amberCreatedAt:'2026-01-01T00:00:00Z',lastReadAt:'2026-01-01T00:00:00Z'}],created:1};
 await h.db.prepare('INSERT INTO shelf_import_receipts(user_id,request_id,payload_hash,response,created_at) VALUES(?,?,?,?,?)').bind(who.userId,'cached-twin','hash',JSON.stringify(response),1000).run();
 await h.db.prepare("INSERT INTO discussion_posts(id,user_id,book_id,slot,kind,body,excerpt,created_at,updated_at) VALUES('old-unlinked',?,?,1,'summary','历史记录','历史简介',1,1)").bind(who.userId,book.id).run();
 await run('delete_shelf_entries',{p_entry_ids:[e.id]},who,3000);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM discussion_posts WHERE user_id=?').bind(who.userId).first('n')).toBe(0);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM reading_visits WHERE user_id=?').bind(who.userId).first('n')).toBe(0);
 expect((await run('get_personal_shelf_entry',{p_entry_id:untouched.id},who)).title).toBe('Exact Book');
 const cached=JSON.parse(await h.db.prepare('SELECT response FROM shelf_import_receipts WHERE user_id=?').bind(who.userId).first('response') as string);
 expect(cached.items[0]).toMatchObject({id:twin.id,seconds:0,amberCreatedAt:null,lastReadAt:null});
});

it('prioritizes reading books globally before pagination while preserving selected order and stored metadata',async()=>{
 const who={...actor,userId:'ordering-reader'},created=[];
 for(let i=0;i<29;i++)created.push(await run('add_shelf_entry',{p_metadata:metadata(`${String(i).padStart(2,'0')}号书`,`${String(28-i).padStart(2,'0')}作者`),p_status:i<3?'reading':i%2?'read':'want'},who,1000+i));
 for(const sort of ['added','readAt','title','author']){
  const first=await run('my_personal_shelf',{p_sort:sort,p_status:'all',p_page:1},who),last=await run('my_personal_shelf',{p_sort:sort,p_status:'all',p_page:2},who);
  expect(first.items.slice(0,3).every((b:any)=>b.status==='reading')).toBe(true);
  expect([...first.items.slice(3),...last.items].every((b:any)=>b.status!=='reading')).toBe(true);
  expect(first.total).toBe(29);expect(first.counts).toEqual({all:29,reading:3,want:13,read:13});
  if(sort==='title')expect(first.items.slice(0,3).map((b:any)=>b.title)).toEqual(['00号书','01号书','02号书']);
  if(sort==='added'||sort==='author')expect(first.items.slice(0,3).map((b:any)=>b.title)).toEqual(['02号书','01号书','00号书']);
 }
 const filtered=await run('my_personal_shelf',{p_status:'want',p_sort:'title'},who);expect(filtered.items.every((b:any)=>b.status==='want')).toBe(true);
 for(const item of created){const stored=await run('get_personal_shelf_entry',{p_entry_id:item.id},who);expect(stored).toEqual(item);}
});

it('atomically deletes all selected personal content, removes counters, and allows a lost-ack retry',async()=>{
 const a=await run('add_shelf_entry',{p_metadata:metadata('有阅读记录的书'),p_status:'reading'}),b=await run('add_shelf_entry',{p_metadata:metadata('待移除的书'),p_status:'want'});
 const book=await run('register_shelf_book',{p_entry_id:a.id});
 await h.db.prepare('INSERT INTO book_totals(user_id,book_id,seconds) VALUES(?,?,?)').bind(actor.userId,book.id,17400).run();
 const visit=await executeReading(h.db,actor,{method:'join_book_session',args:{p_room_id:'00000000-0000-4000-8000-000000000001',p_client_id:'bulk-tab',p_book_id:book.id}},1000) as any;
 for(let seq=1;seq<=30;seq++)await executeReading(h.db,actor,{method:'reading_command',args:{p_visit_id:visit.visit.id,p_epoch:visit.visit.epoch,p_seq:seq,p_action:'heartbeat',p_activity:true}},1000+seq*20000);
 await executeReading(h.db,actor,{method:'finish_book_session',args:{p_visit_id:visit.visit.id,p_epoch:visit.visit.epoch,p_seq:31,p_body:'只属于我的一句话'}},601000);
 const args={p_entry_ids:[a.id,b.id]},before=await run('get_personal_shelf_entry',{p_entry_id:a.id});
 await h.db.prepare("INSERT INTO discussion_posts(id,user_id,book_id,slot,kind,body,excerpt,created_at,updated_at) VALUES('old-post',?,?,1,'summary','历史记录','历史简介',1,1)").bind(actor.userId,book.id).run();
 expect(await run('delete_shelf_entries',args)).toEqual({deleted:2});expect(await run('delete_shelf_entries',args)).toEqual({deleted:2});
 expect((await run('my_personal_shelf')).total).toBe(0);expect((await run('my_removed_shelf')).total).toBe(0);
 await expect(run('get_personal_shelf_entry',{p_entry_id:a.id})).rejects.toThrow('FORBIDDEN');
 expect(before.seconds).toBe(18000);expect(before.amberCreatedAt).toBeTruthy();
 const history=await executeBooks(h.db,actor,{method:'my_reading_history_page',args:{p_book_id:book.id,p_page:1}},3000) as any;
 expect(history.items).toEqual([]);
 for(const table of ['reading_visits','reading_segments','reading_notes','book_totals','ambers','discussion_posts','anonymous_identities','daily_totals'])expect(await h.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE user_id=?`).bind(actor.userId).first('n')).toBe(0);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM reading_command_receipts WHERE visit_id=?').bind(visit.visit.id).first('n')).toBe(0);
 expect(await h.db.prepare("SELECT id FROM discussion_posts WHERE id='old-post'").first('id')).toBeNull();
 expect((await executeReading(h.db,actor,{method:'reading_summary',args:{}},3000) as any).totalSeconds).toBe(0);
});

it('rejects foreign/missing targets as a whole batch and bounds selection payload',async()=>{
 const own=await run('add_shelf_entry',{p_metadata:metadata('不能部分移除'),p_status:'want'});
 const foreign=await run('add_shelf_entry',{p_metadata:metadata('别人的书'),p_status:'want'},{...actor,userId:'other-reader'});
 for(const id of [foreign.id,'missing'])await expect(run('delete_shelf_entries',{p_entry_ids:[own.id,id]})).rejects.toThrow('FORBIDDEN');
 expect((await run('get_personal_shelf_entry',{p_entry_id:own.id})).hidden).toBe(false);
 for(const ids of [[],[own.id,own.id],[null],Array.from({length:25},(_,i)=>`id-${i}`),'not-an-array'])await expect(run('delete_shelf_entries',{p_entry_ids:ids})).rejects.toThrow('INVALID_INPUT');
});

it('blocks live reading, preserves another reader and unrelated cross-midnight time, and purges imported receipt content',async()=>{
 const own=await run('add_shelf_entry',{p_metadata:metadata('不影响其他人的书'),p_status:'reading'}),book=await run('register_shelf_book',{p_entry_id:own.id});
 const who={...actor,userId:'remaining-reader'};await bootstrapProfile(h.db,who,1000);
 const other=await run('add_shelf_entry',{p_metadata:metadata('不影响其他人的书'),p_status:'read'},who);await run('register_shelf_book',{p_entry_id:other.id},who);
 await h.db.prepare('INSERT INTO book_totals(user_id,book_id,seconds) VALUES(?,?,?)').bind(who.userId,book.id,123).run();
 const visit=await executeReading(h.db,actor,{method:'join_book_session',args:{p_room_id:'00000000-0000-4000-8000-000000000001',p_client_id:'deletion-live',p_book_id:book.id}},1000) as any;
 await expect(run('delete_shelf_entries',{p_entry_ids:[own.id]},actor,2000)).rejects.toThrow('ACTIVE_READING');
 await executeReading(h.db,actor,{method:'finish_book_session',args:{p_visit_id:visit.visit.id,p_epoch:visit.visit.epoch,p_seq:1,p_body:''}},2000);
 await h.db.prepare('INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind('unrelated',actor.userId,'00000000-0000-4000-8000-000000000001','tab','epoch',1,'reading',1,2,2,2,2,600).run();
 const midnight=Date.parse('2026-10-11T16:00:00Z');await h.db.prepare('INSERT INTO reading_segments(id,visit_id,user_id,book_id,started_at,ended_at,seconds) VALUES(?,?,?,?,?,?,?)').bind('unrelated-cross-midnight','unrelated',actor.userId,null,midnight-5000,midnight+5000,10).run();
 await run('delete_shelf_entries',{p_entry_ids:[own.id]});
 expect(await h.db.prepare('SELECT seconds FROM book_totals WHERE user_id=? AND book_id=?').bind(who.userId,book.id).first('seconds')).toBe(123);
 expect((await run('get_personal_shelf_entry',{p_entry_id:other.id},who)).hidden).toBe(false);
 expect((await executeReading(h.db,actor,{method:'reading_summary',args:{}},3000) as any).days).toEqual([{day:'2026-10-12',seconds:5},{day:'2026-10-11',seconds:5}]);
 const {normalizeCandidate}=await import('../../../src/lib/bookshelf/normalize');
 const batch=[{candidate:normalizeCandidate(metadata('导入删除书'),'file',0),choice:{rowId:'0',action:'new',status:'want',targetId:null}}];
 const imported=await run('import_shelf_batch',{p_request_id:'delete-import',p_rows:batch});await run('delete_shelf_entries',{p_entry_ids:[imported.items[0].id]});
 expect(await run('import_shelf_batch',{p_request_id:'delete-import',p_rows:batch})).toMatchObject({items:[]});
 expect((await run('my_personal_shelf',{p_query:'导入删除书'})).total).toBe(0);
 expect(await h.db.prepare('SELECT response FROM shelf_import_receipts WHERE user_id=? AND request_id=?').bind(actor.userId,'delete-import').first('response')).not.toContain('导入删除书');
});
