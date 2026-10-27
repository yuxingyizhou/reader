import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeShelf} from '../../src/server/cloudflare/shelf';
import {planImportBatch} from '../../src/server/cloudflare/import-limits';
import {normalizeCandidate} from '../../src/lib/bookshelf/normalize';
import type {Actor,ApiRequest} from '../../src/server/cloudflare/protocol';
import type {ImportBatchRow} from '../../src/lib/bookshelf/types';
let h:Awaited<ReturnType<typeof createHarness>>,entry:any,imported:any;
const actor:Actor={userId:'shelf-reader',sessionId:'session',role:'user',isAnonymous:false};
const metadata=(i:number)=>({title:`书籍 ${i}`,author:'真实作者',isbn:null,coverUrl:null,intro:'私人简介',sourceUrl:null});
const rows=(n:number):ImportBatchRow[]=>Array.from({length:n},(_,i)=>({candidate:normalizeCandidate({...metadata(i),externalId:`source-${i}`},'file',i),choice:{rowId:String(i),action:'new',targetId:null,status:'want'}}));
const run=(method:ApiRequest['method'],args:Record<string,unknown>={},who=actor)=>executeShelf(h.db,who,{method,args},1000) as Promise<any>;
beforeAll(async()=>{h=await createHarness();});afterAll(async()=>{await h?.dispose();});
it('keeps private metadata, 24-per-page status/sort and no implicit public book',async()=>{
 for(let i=0;i<25;i++)await run('add_shelf_entry',{p_metadata:metadata(i),p_status:i%2?'reading':'want'});
 const p=await run('my_personal_shelf',{p_query:'',p_status:'all',p_sort:'title',p_page:1});expect(p.items).toHaveLength(24);expect(p.total).toBe(25);expect(p.counts.reading).toBe(12);entry=p.items[0];
 expect(await h.db.prepare('SELECT COUNT(*) n FROM books').first('n')).toBe(0);
 await expect(run('get_personal_shelf_entry',{p_entry_id:entry.id},{...actor,userId:'foreign'})).rejects.toThrow('FORBIDDEN');
 await run('hide_shelf_entry',{p_entry_id:entry.id});expect((await run('my_removed_shelf',{p_page:1})).items[0].id).toBe(entry.id);
 await run('restore_shelf_entry',{p_entry_id:entry.id});const book=await run('register_shelf_book',{p_entry_id:entry.id});expect(book.title).toBe(entry.title);
 await expect(run('update_shelf_entry',{p_entry_id:entry.id,p_metadata:{...metadata(0),title:'更换书名'},p_status:'read'})).rejects.toThrow('BOOK_IDENTITY_LOCKED');
});
it('searches long Chinese titles and treats injection characters as literal',async()=>{
 const title='很长的中文书名不能使用超过五十字节的LIKE模式字符串';await run('add_shelf_entry',{p_metadata:{...metadata(99),title},p_status:'want'});
 expect((await run('my_personal_shelf',{p_query:title,p_status:'all',p_sort:'added',p_page:1})).items).toHaveLength(1);
 expect((await run('my_personal_shelf',{p_query:"x'; DROP TABLE shelf_entries;--",p_status:'all',p_sort:'added',p_page:1})).items).toHaveLength(0);
});
it('imports fifty rows atomically with bounded queries/bindings and exact receipts',async()=>{
 const input=rows(50),plan=planImportBatch(input);expect(plan.count).toBe(50);expect(plan.queryCount).toBeLessThanOrEqual(35);expect(plan.maxBindings).toBeLessThanOrEqual(100);
 const result=await run('import_shelf_batch',{p_request_id:'batch-a',p_rows:input});expect(result.added).toBe(50);
 expect(await run('import_shelf_batch',{p_request_id:'batch-a',p_rows:input})).toEqual(result);
 await expect(run('import_shelf_batch',{p_request_id:'batch-a',p_rows:rows(49)})).rejects.toThrow('SEQ_CONFLICT');
 imported=result.items[0];await run('hide_shelf_entry',{p_entry_id:imported.id});const duplicate=await run('import_shelf_batch',{p_request_id:'batch-repeat',p_rows:input});expect(duplicate.skipped).toBe(50);expect((await run('get_personal_shelf_entry',{p_entry_id:imported.id})).hidden).toBe(true);
});
it('rejects the entire batch on a foreign target and never covers later manual changes on replay',async()=>{
 const input=rows(2);input[0].candidate.externalId='rollback-new';input[1].choice.action='update';input[1].choice.targetId='foreign';
 const before=await h.db.prepare('SELECT COUNT(*) n FROM shelf_entries').first('n');await expect(run('import_shelf_batch',{p_request_id:'invalid-batch',p_rows:input})).rejects.toThrow('FORBIDDEN');expect(await h.db.prepare('SELECT COUNT(*) n FROM shelf_entries').first('n')).toBe(before);
 const target=await run('get_personal_shelf_entry',{p_entry_id:imported.id});
 const update=rows(1);update[0].choice={rowId:'0',action:'update',targetId:target.id,status:'read'};update[0].candidate.intro='更新资料';update[0].candidate.externalProgress=50;
 await run('import_shelf_batch',{p_request_id:'update-a',p_rows:update});await run('update_shelf_entry',{p_entry_id:target.id,p_metadata:metadata(0),p_status:'reading'});
 await run('import_shelf_batch',{p_request_id:'update-a',p_rows:update});expect((await run('get_personal_shelf_entry',{p_entry_id:target.id})).status).toBe('reading');
});

it('searches ISBN in the owned shelf without leaking another account or breaking literal search',async()=>{
 const mine={...actor,userId:'isbn-search-owner'},other={...actor,userId:'isbn-search-other'};
 const book=await run('add_shelf_entry',{p_metadata:{...metadata(90),isbn:'9780140328721'},p_status:'reading'},mine);
 await run('add_shelf_entry',{p_metadata:{...metadata(91),isbn:'9780140328721'},p_status:'want'},other);
 expect((await run('my_personal_shelf',{p_query:'9780140328721'},mine)).items.map((i:any)=>i.id)).toEqual([book.id]);
 expect((await run('my_personal_shelf',{p_query:'";DROP TABLE books;--'},mine)).total).toBe(0);
 expect((await run('my_personal_shelf',{p_query:'真实作者'},mine)).total).toBe(1);
});
