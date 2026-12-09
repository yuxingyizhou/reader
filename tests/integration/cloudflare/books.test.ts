import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeBooks} from '../../../src/server/cloudflare/catalog/books';
import {executeReading,bootstrapProfile} from '../../../src/server/cloudflare/reading/reading';
import type {Actor,ApiRequest} from '../../../src/server/cloudflare/protocol';
const actor:Actor={userId:'book-user',sessionId:'book-session',role:'user',isAnonymous:false};
let h:Awaited<ReturnType<typeof createHarness>>,book:any,finish:any;
const run=(method:ApiRequest['method'],args:Record<string,unknown>={},who=actor)=>executeBooks(h.db,who,{method,args},Date.now()) as Promise<any>;
beforeAll(async()=>{h=await createHarness();await bootstrapProfile(h.db,actor,1000);});afterAll(async()=>{await h?.dispose();});
it('records real books with long Chinese search and no SQL injection',async()=>{
 const title='这是一本长中文书名用于验证字符长度和中文查询可以超过五十字节';book=await run('add_book',{p_title:title,p_author:'真实作者'});
 expect(await run('catalog_books',{p_query:title,p_offset:0})).toEqual([book]);
 expect(await run('catalog_books',{p_query:"x'; DROP TABLE books;--",p_offset:0})).toEqual([]);
 expect(await run('get_book',{p_book_id:book.id})).toEqual(book);
});
it('finishes without a note and generates amber at five confirmed hours only once',async()=>{
 await h.db.prepare('INSERT INTO book_totals(user_id,book_id,seconds) VALUES(?,?,?)').bind(actor.userId,book.id,17400).run();
 const s=await executeReading(h.db,actor,{method:'join_book_session',args:{p_room_id:'00000000-0000-4000-8000-000000000001',p_client_id:'book-tab',p_book_id:book.id}},1000) as any;
 finish={p_visit_id:s.visit.id,p_epoch:s.visit.epoch,p_seq:31,p_body:''};
 for(let seq=1;seq<=30;seq++)await executeReading(h.db,actor,{method:'reading_command',args:{p_visit_id:s.visit.id,p_epoch:s.visit.epoch,p_seq:seq,p_action:'heartbeat',p_activity:true}},1000+seq*20000);
 await executeReading(h.db,actor,{method:'finish_book_session',args:finish},601000);
 const shelf=await run('my_book_shelf');expect(shelf[0].seconds).toBe(18000);expect(shelf[0].amberCreatedAt).toBeTruthy();
 await executeReading(h.db,actor,{method:'finish_book_session',args:finish},12000);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM ambers').first('n')).toBe(1);
 expect((await run('my_reading_history_page',{p_page:1})).items[0].note).toBeNull();
});
it('allows exactly fifty Unicode characters and deletion does not resurrect via finish receipt',async()=>{
 await run('save_reading_note',{p_visit_id:finish.p_visit_id,p_body:'🌿'.repeat(50)});
 await expect(run('save_reading_note',{p_visit_id:finish.p_visit_id,p_body:'🌿'.repeat(51)})).rejects.toThrow('NOTE_TOO_LONG');
 await expect(run('save_reading_note',{p_visit_id:finish.p_visit_id,p_body:'private'},{...actor,userId:'foreign'})).rejects.toThrow('FORBIDDEN');
 await run('delete_reading_note',{p_visit_id:finish.p_visit_id});
 await executeReading(h.db,actor,{method:'finish_book_session',args:finish},12000);
 expect((await run('my_reading_one_lines_page',{p_page:1})).items).toEqual([]);
 expect((await run('my_book_shelf'))[0].seconds).toBe(18000);
});
it('paginates journal records five per page and clamps stale final pages',async()=>{
 for(let i=0;i<6;i++)await h.db.prepare('INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(`history-${i}`,actor.userId,'00000000-0000-4000-8000-000000000001','tab','epoch',1,'reading',2000+i,3000+i,3000+i,3000+i,3000+i,600).run();
 const p=await run('my_reading_history_page',{p_page:1});expect(p.items).toHaveLength(5);expect(p.total).toBe(7);
 const last=await run('my_reading_history_page',{p_page:999});expect(last.page).toBe(2);expect(last.items).toHaveLength(2);
 expect((await run('my_reading_history_page',{p_page:1},{...actor,userId:'foreign'})).items).toEqual([]);
});
