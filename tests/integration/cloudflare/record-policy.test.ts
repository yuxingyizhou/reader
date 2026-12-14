import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeReading,bootstrapProfile} from '../../../src/server/cloudflare/reading/reading';
import {executeBooks} from '../../../src/server/cloudflare/catalog/books';
import type {Actor,ApiRequest} from '../../../src/server/cloudflare/protocol';
let h:Awaited<ReturnType<typeof createHarness>>;
const actor:Actor={userId:'policy-reader',sessionId:'policy-session',role:'user',isAnonymous:false};
const room='00000000-0000-4000-8000-000000000001';
const reading=(method:string,args:Record<string,unknown>,now:number,who=actor)=>executeReading(h.db,who,{method,args} as ApiRequest,now) as Promise<any>;
const books=(method:string,args:Record<string,unknown>={},who=actor)=>executeBooks(h.db,who,{method,args} as ApiRequest,900000) as Promise<any>;
beforeAll(async()=>{h=await createHarness();await bootstrapProfile(h.db,actor,1000);});
afterAll(async()=>{await h?.dispose();});
async function session(title:string,seconds:number,start=1000){
 const book=await books('add_book',{p_title:title,p_author:'作者'});
 const s=await reading('join_book_session',{p_room_id:room,p_client_id:'policy-tab',p_book_id:book.id},start);let seq=0,now=start;
 for(let elapsed=0;elapsed<seconds;){const piece=Math.min(20,seconds-elapsed);elapsed+=piece;now+=piece*1000;await reading('reading_command',{p_visit_id:s.visit.id,p_epoch:s.visit.epoch,p_seq:++seq,p_action:'heartbeat',p_activity:true},now);}
 return {book,visit:s.visit,now,finish:{p_visit_id:s.visit.id,p_epoch:s.visit.epoch,p_seq:seq+1,p_body:'一句话'}};
}
it('does not count 599 seconds, records exactly 600 once, and credits all pending time on crossing',async()=>{
 const short=await session('不足十分钟',599);
 expect((await reading('reading_summary',{},short.now)).totalSeconds).toBe(0);
 await reading('finish_book_session',short.finish,short.now);
 expect((await books('my_reading_history_page')).total).toBe(0);expect((await books('my_reading_one_lines_page')).total).toBe(0);expect(await books('my_book_shelf')).toEqual([]);
 await expect(books('save_reading_note',{p_visit_id:short.visit.id,p_body:'补一句'})).rejects.toThrow('READING_TOO_SHORT');
 const long=await session('恰好十分钟',600,700000);
 expect((await reading('reading_summary',{},long.now)).totalSeconds).toBe(600);
 await reading('reading_command',{p_visit_id:long.visit.id,p_epoch:long.visit.epoch,p_seq:30,p_action:'heartbeat',p_activity:true},long.now+1000);
 expect((await reading('reading_summary',{},long.now)).totalSeconds).toBe(600);
 await reading('finish_book_session',long.finish,long.now);await reading('finish_book_session',long.finish,long.now+1000);
 const history=await books('my_reading_history_page');expect(history.total).toBe(1);expect(history.items[0]).toMatchObject({seconds:600,note:'一句话'});
 expect((await books('my_book_shelf'))[0].seconds).toBe(600);
});
it('deletes one ended record and note, adjusts totals and amber, preserves discussion and other visits, and safely retries',async()=>{
 const v=await session('删除记录的书',600,2000000);await reading('finish_book_session',v.finish,v.now);
 await h.db.prepare("INSERT INTO discussion_posts(id,user_id,book_id,slot,kind,body,excerpt,created_at,updated_at) VALUES('keep-discussion',?,?,1,'summary','历史记录','历史简介',1,1)").bind(actor.userId,v.book.id).run();
 await h.db.prepare('INSERT INTO ambers(user_id,book_id,created_at) VALUES(?,?,?)').bind(actor.userId,v.book.id,1).run();
 await expect(books('delete_reading_record',{p_visit_id:v.visit.id},{...actor,userId:'foreign'})).rejects.toThrow('FORBIDDEN');
 await books('delete_reading_record',{p_visit_id:v.visit.id});await books('delete_reading_record',{p_visit_id:v.visit.id});
 expect((await books('my_reading_history_page')).total).toBe(1);expect((await reading('reading_summary',{},v.now)).totalSeconds).toBe(600);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM ambers WHERE user_id=? AND book_id=?').bind(actor.userId,v.book.id).first('n')).toBe(0);
 expect(await h.db.prepare("SELECT id FROM discussion_posts WHERE id='keep-discussion'").first('id')).toBe('keep-discussion');
 for(const table of ['reading_notes','reading_segments','reading_command_receipts'])expect(await h.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE visit_id=?`).bind(v.visit.id).first('n')).toBe(0);
 await expect(reading('finish_book_session',v.finish,v.now+1000)).rejects.toThrow('VISIT_ENDED');
 await expect(books('save_reading_note',{p_visit_id:v.visit.id,p_body:'不能恢复'})).rejects.toThrow('FORBIDDEN');
 const live=await session('未结束不能删除',600,4000000);
 await expect(books('delete_reading_record',{p_visit_id:live.visit.id})).rejects.toThrow('ACTIVE_READING');
 await reading('finish_book_session',live.finish,live.now);
});
it('credits crossing-midnight pending segments correctly and excludes rest from the minimum',async()=>{
 const who={...actor,userId:'midnight-policy'};await bootstrapProfile(h.db,who,1000);
 const book=await books('add_book',{p_title:'午夜阅读',p_author:'作者'}),midnight=Date.parse('2026-10-11T16:00:00Z'),start=midnight-300000;
 const v=(await reading('join_book_session',{p_room_id:room,p_client_id:'midnight',p_book_id:book.id},start,who)).visit;
 for(let seq=1;seq<=31;seq++)await reading('reading_command',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:seq,p_action:'heartbeat',p_activity:true},start+seq*20000,who);
 expect((await reading('reading_summary',{},start+620000,who)).days).toEqual([{day:'2026-10-12',seconds:320},{day:'2026-10-11',seconds:300}]);
 await reading('finish_book_session',{p_visit_id:v.id,p_epoch:v.epoch,p_seq:32,p_body:''},start+620000,who);
 const rested=await session('休息不算时长',599,6000000);
 await reading('reading_command',{p_visit_id:rested.visit.id,p_epoch:rested.visit.epoch,p_seq:31,p_action:'rest'},rested.now);
 for(let seq=32;seq<=35;seq++)await reading('reading_command',{p_visit_id:rested.visit.id,p_epoch:rested.visit.epoch,p_seq:seq,p_action:'heartbeat'},rested.now+(seq-31)*20000);
 await reading('finish_book_session',{...rested.finish,p_seq:36},rested.now+80000);
 expect((await books('my_reading_history_page',{p_book_id:rested.book.id})).total).toBe(0);
});
it('retains an amber if deleting one record leaves five qualifying hours',async()=>{
 const title='保留五小时琥珀',book=await books('add_book',{p_title:title,p_author:'作者'}),id='remaining-five-hours';
 await h.db.prepare('INSERT INTO reading_visits(id,user_id,room_id,book_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,actor.userId,room,book.id,'fixture','fixture',1,'reading',1,18000001,18000001,18000001,18000001,18000).run();
 const segments=Array.from({length:900},(_,i)=>({id:`keep-${i}`,start:1+i*20000,end:1+(i+1)*20000}));
 await h.db.prepare("INSERT INTO reading_segments SELECT json_extract(value,'$.id'),?,?,?,json_extract(value,'$.start'),json_extract(value,'$.end'),20 FROM json_each(?)").bind(id,actor.userId,book.id,JSON.stringify(segments)).run();
 await h.db.prepare('INSERT INTO book_totals VALUES(?,?,18000)').bind(actor.userId,book.id).run();await h.db.prepare('INSERT INTO ambers VALUES(?,?,12345)').bind(actor.userId,book.id).run();
 const v=await session(title,600,20000000);await reading('finish_book_session',v.finish,v.now);await books('delete_reading_record',{p_visit_id:v.visit.id});
 expect(await h.db.prepare('SELECT seconds FROM book_totals WHERE user_id=? AND book_id=?').bind(actor.userId,book.id).first('seconds')).toBe(18000);
 expect(await h.db.prepare('SELECT created_at FROM ambers WHERE user_id=? AND book_id=?').bind(actor.userId,book.id).first('created_at')).toBe(12345);
});
it('migrates existing counters and cached snapshots without erasing import retry hashes',async()=>{
 const {readFile}=await import('node:fs/promises'),short=await h.db.prepare("SELECT book_id FROM reading_visits WHERE user_id=? AND seconds=599 LIMIT 1").bind(actor.userId).first('book_id');
 await h.db.prepare('INSERT INTO shelf_import_receipts VALUES(?,?,?,?,?)').bind(actor.userId,'migration-cache','opaque-hash',JSON.stringify({items:[{id:'absent-entry',bookId:short,seconds:599,amberCreatedAt:'stale',lastReadAt:'stale'}]}),1).run();
 const sql=(await readFile('cloudflare/migrations/0005_reading_threshold.sql','utf8')).replace(/^\s*--.*$/gm,'');for(const part of sql.split(';').map(s=>s.trim()).filter(Boolean))await h.db.prepare(part).run();
 const cached=await h.db.prepare('SELECT payload_hash,response FROM shelf_import_receipts WHERE request_id=?').bind('migration-cache').first<any>();expect(cached.payload_hash).toBe('opaque-hash');expect(JSON.parse(cached.response).items[0]).toMatchObject({seconds:0,amberCreatedAt:null,lastReadAt:null});
 expect(await h.db.prepare('SELECT COUNT(*) n FROM book_totals WHERE user_id=? AND book_id=?').bind(actor.userId,short).first('n')).toBe(0);
});
