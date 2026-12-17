import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
import {executeShelf} from '../../../src/server/cloudflare/shelf/shelf';
import {executeBooks} from '../../../src/server/cloudflare/catalog/books';
import {initialImportChoice} from '../../../src/lib/bookshelf/import-runner';
import {normalizeCandidate} from '../../../src/lib/bookshelf/normalize';
import * as weread from '../../../src/lib/weread/client';
import * as sync from '../../../src/server/cloudflare/catalog/weread-sync';
import type {Actor,ApiRequest} from '../../../src/server/cloudflare/protocol';
const actor:Actor={userId:'sync-reader',sessionId:'sync-session',isAnonymous:false,role:'user'};
let h:Awaited<ReturnType<typeof createHarness>>,entry:any;
const run=(method:string,args:Record<string,unknown>={},who=actor)=>executeShelf(h.db,who,{method,args} as ApiRequest,1000) as Promise<any>;
beforeAll(async()=>{h=await createHarness();const candidate=normalizeCandidate({title:'真实书',author:'作者',externalId:'wx-1'},'weread',0);entry=(await run('import_shelf_batch',{p_request_id:'initial',p_rows:[{candidate,choice:{rowId:candidate.rowId,action:'new',status:'want',targetId:null}}]})).items[0];});
afterAll(()=>h?.dispose());
it('lists only owned visible WeRead bindings across shelf pages',async()=>{
 expect(await run('my_weread_sync_targets')).toEqual([{entryId:entry.id,externalId:'wx-1',title:'真实书',status:'want',lastReadAt:null,externalSeconds:0}]);
 expect(await run('my_weread_sync_targets',{}, {...actor,userId:'other'})).toEqual([]);
 await run('hide_shelf_entry',{p_entry_id:entry.id});expect(await run('my_weread_sync_targets')).toEqual([]);await run('restore_shelf_entry',{p_entry_id:entry.id});
});
it('gets exact per-book seconds, completion and last-read date without returning the key',async()=>{
 const load=(weread as any).loadWereadProgress;expect(load).toBeTypeOf('function');
 const rows=await load('wrk-fixture-only',['wx-1','wx-2','bad'],{signal:new AbortController().signal,fetcher:async(_url:string,init:RequestInit)=>{
  const body=JSON.parse(String(init.body));expect(body.api_name).toBe('/book/getprogress');expect(body.bookId).toBeTypeOf('string');
  if(body.bookId==='bad')return Response.json({errcode:8});
  return Response.json({bookId:body.bookId,book:{progress:body.bookId==='wx-1'?100:1,finishTime:body.bookId==='wx-1'?1000:undefined,updateTime:900,readingTime:body.bookId==='wx-1'?18000:700,recordReadingTime:0,isStartReading:1},timestamp:1001});
 }});
 expect(rows.items).toEqual([{externalId:'wx-1',status:'read',lastReadAt:'1970-01-01T00:15:00.000Z',seconds:18000,progress:100},{externalId:'wx-2',status:'reading',lastReadAt:'1970-01-01T00:15:00.000Z',seconds:700,progress:1}]);
 expect(rows.failed).toEqual(['bad']);expect(JSON.stringify(rows)).not.toContain('wrk-fixture');
});
it('uses actual readingTime rather than zero recordReadingTime for ordinary reading totals',async()=>{
 const result=await weread.loadWereadProgress('wrk-fixture-only',['regular','missing'],{signal:new AbortController().signal,fetcher:async(_url,init)=>{
  const id=JSON.parse(String(init?.body)).bookId;
  return Response.json({bookId:id,book:{progress:100,finishTime:1000,updateTime:1001,recordReadingTime:0,...(id==='regular'?{readingTime:28294}:{})}});
 }});
 expect(result.items).toEqual([{externalId:'regular',status:'read',lastReadAt:'1970-01-01T00:16:41.000Z',seconds:28294,progress:100}]);
 expect(result.failed).toEqual(['missing']);
});
it('stops all preview workers after a fatal provider rejection, including a sibling already in flight',async()=>{
 const calls:string[]=[];let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});let siblingSignal:AbortSignal|undefined;
 const pending=weread.loadWereadProgress('wrk-fixture-only',['a','b','c','d'],{signal:new AbortController().signal,fetcher:async(_url,init)=>{const id=JSON.parse(String(init?.body)).bookId;calls.push(id);if(id==='a')return Response.json({}, {status:429});siblingSignal=init?.signal||undefined;await held;return Response.json({bookId:id,book:{progress:1,updateTime:900,readingTime:700,recordReadingTime:0,isStartReading:1}});}});
 await expect(pending).rejects.toThrow('UPSTREAM_RATE_LIMITED');expect(siblingSignal?.aborted).toBe(true);release();await new Promise(resolve=>setTimeout(resolve,20));expect(calls).toEqual(['a','b']);
});
it('keeps selected editions of one shelf entry together at the twenty-call batch boundary',()=>{
 const plan=(weread as any).planWereadBatches;expect(plan).toBeTypeOf('function');
 const targets=[{entryId:'shared',externalId:'first'},...Array.from({length:38},(_,i)=>({entryId:`entry-${i}`,externalId:`id-${i}`})),{entryId:'shared',externalId:'last'}];
 const batches=plan(targets);expect(batches.map((b:any[])=>b.length)).toEqual([20,20]);expect(batches[0].slice(0,2).map((t:any)=>t.externalId)).toEqual(['first','last']);expect(batches[1].some((t:any)=>t.entryId==='shared')).toBe(false);
 expect(()=>plan(Array.from({length:21},(_,i)=>({entryId:'shared',externalId:String(i)})))).toThrow('TOO_MANY_EDITIONS');
});
const secret='test-only-sync-signature-secret-0123456789';
async function preview(seconds:number,now:number,status='reading'){
 const create=(sync as any).createSyncPreview;expect(create).toBeTypeOf('function');
 return create(h.db,actor,secret,'wrk-fixture-only',['wx-1'],now,{signal:new AbortController().signal,fetcher:async()=>Response.json({bookId:'wx-1',book:{progress:status==='read'?100:50,finishTime:status==='read'?900:undefined,updateTime:900,readingTime:seconds,recordReadingTime:0,isStartReading:1}})});
}
async function commit(token:string,now:number,who=actor){const apply=(sync as any).commitWereadSync;expect(apply).toBeTypeOf('function');return apply(h.db,who,secret,token,now);}
it('previews without writing, verifies provenance, uses absolute totals and unlocks private amber',async()=>{
 const p=await preview(18000,2000,'read');expect(p.rows[0]).toMatchObject({entryId:entry.id,seconds:18000,previousSeconds:0,status:'read'});
 // A still-open preview signed by the earlier counter implementation must be reloaded.
 const payload=JSON.parse(Buffer.from(p.token.split('.')[0],'base64url').toString());delete payload.durationSource;
 const legacyValue=new TextEncoder().encode(JSON.stringify(payload)),legacyKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(`weread-sync-v1:${secret}`),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const legacySignature=await crypto.subtle.sign('HMAC',legacyKey,legacyValue),legacyToken=`${Buffer.from(legacyValue).toString('base64url')}.${Buffer.from(legacySignature).toString('base64url')}`;
 await expect(commit(legacyToken,2001)).rejects.toThrow('SYNC_PREVIEW_CHANGED');
 expect(JSON.stringify(p)).not.toContain('wrk-fixture');expect((await run('get_personal_shelf_entry',{p_entry_id:entry.id})).amberCreatedAt).toBeNull();
 await expect(commit(p.token,2001,{...actor,userId:'other'})).rejects.toThrow('SYNC_PREVIEW_INVALID');
 await expect(commit(p.token+'x',2001)).rejects.toThrow('SYNC_PREVIEW_INVALID');
 await expect(commit(p.token,2001,{...actor,sessionId:'new-session'})).rejects.toThrow('SYNC_PREVIEW_INVALID');
 await expect(commit(p.token,902001)).rejects.toThrow('SYNC_PREVIEW_EXPIRED');
 await commit(p.token,2001);let item=await run('get_personal_shelf_entry',{p_entry_id:entry.id});
 expect(item).toMatchObject({status:'read',seconds:0,externalSeconds:18000,amberSeconds:18000,externalProgress:100});expect(item.amberCreatedAt).toBe('1970-01-01T00:00:02.001Z');
 expect(await h.db.prepare('SELECT COUNT(*) n FROM books').first('n')).toBe(0);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM reading_visits').first('n')).toBe(0);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM daily_totals').first('n')).toBe(0);
 await commit(p.token,2002);expect((await run('get_personal_shelf_entry',{p_entry_id:entry.id})).amberSeconds).toBe(18000);
 const books=await executeBooks(h.db,actor,{method:'my_book_shelf',args:{}},2003) as any[];expect(books).toHaveLength(1);expect(books[0]).toMatchObject({seconds:18000,shelfEntryId:entry.id});
});
it('keeps local time separate and takes the larger total, preserving amber after a lower external correction',async()=>{
 const book=await run('register_shelf_book',{p_entry_id:entry.id});await h.db.prepare('INSERT INTO book_totals VALUES(?,?,20000)').bind(actor.userId,book.id).run();await h.db.prepare('INSERT INTO ambers VALUES(?,?,1500)').bind(actor.userId,book.id).run();
 await commit((await preview(19000,3000)).token,3001);
 const item=await run('get_personal_shelf_entry',{p_entry_id:entry.id});expect(item).toMatchObject({seconds:20000,externalSeconds:19000,amberSeconds:20000});expect(item.amberCreatedAt).toBe('1970-01-01T00:00:01.500Z');
 await commit((await preview(1000,4000)).token,4001);expect((await run('get_personal_shelf_entry',{p_entry_id:entry.id})).amberSeconds).toBe(20000);
 const books=await executeBooks(h.db,actor,{method:'my_book_shelf',args:{}},4002) as any[];expect(books).toHaveLength(1);expect(books[0].seconds).toBe(20000);
});
it('retains external amber when deleting a local record, without fabricating journals or daily credit',async()=>{
 await commit((await preview(22000,4500)).token,4501);const book=await run('register_shelf_book',{p_entry_id:entry.id});
 await h.db.prepare('INSERT INTO reading_visits(id,user_id,room_id,book_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind('sync-local-visit',actor.userId,'00000000-0000-4000-8000-000000000001',book.id,'fixture','fixture',1,'reading',1,600001,600001,600001,600001,600).run();
 await h.db.prepare('INSERT INTO reading_segments VALUES(?,?,?,?,?,?,?)').bind('sync-local-segment','sync-local-visit',actor.userId,book.id,1,600001,600).run();
 await h.db.prepare('INSERT INTO reading_notes VALUES(?,?,?,?)').bind('sync-local-visit',actor.userId,'私人一句话',1).run();
 await executeBooks(h.db,actor,{method:'delete_reading_record',args:{p_visit_id:'sync-local-visit'}},4600);
 const item=await run('get_personal_shelf_entry',{p_entry_id:entry.id});expect(item).toMatchObject({seconds:0,externalSeconds:22000,amberSeconds:22000});expect(item.amberCreatedAt).toBeTruthy();
 expect(await h.db.prepare('SELECT COUNT(*) n FROM reading_notes').first('n')).toBe(0);expect(await h.db.prepare('SELECT COUNT(*) n FROM daily_totals').first('n')).toBe(0);
 const journal=await executeBooks(h.db,actor,{method:'my_reading_history_page',args:{}},4601) as any;expect(journal.total).toBe(0);
});
it('does not replay older snapshots over a manual edit and rejects new previews that race a manual edit',async()=>{
 const p=await preview(2000,5000);await commit(p.token,5001);
 await run('update_shelf_entry',{p_entry_id:entry.id,p_metadata:{title:'真实书',author:'作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null},p_status:'want'});
 await commit(p.token,5002);expect((await run('get_personal_shelf_entry',{p_entry_id:entry.id})).status).toBe('want');
 const next=await preview(3000,6000);await run('update_shelf_entry',{p_entry_id:entry.id,p_metadata:{title:'真实书',author:'作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null},p_status:'read'});
 await expect(commit(next.token,6001)).rejects.toThrow('SYNC_PREVIEW_CHANGED');
 const older=await preview(500,6500),newer=await preview(4000,7000);await commit(newer.token,7001);await commit(older.token,7002);expect((await run('get_personal_shelf_entry',{p_entry_id:entry.id})).externalSeconds).toBe(4000);
});
it('uses the most recently read linked edition for shared status, while durations remain a maximum',async()=>{
 const first=normalizeCandidate({title:'版本测试书',author:'作者',externalId:'edition-new'},'weread',0),second=normalizeCandidate({title:'版本测试书',author:'作者',externalId:'edition-old'},'weread',0);
 const e=(await run('import_shelf_batch',{p_request_id:'edition-first',p_rows:[{candidate:first,choice:{rowId:first.rowId,action:'new',status:'want',targetId:null}}]})).items[0];
 await run('import_shelf_batch',{p_request_id:'edition-link',p_rows:[{candidate:second,choice:{rowId:second.rowId,action:'link',status:'want',targetId:e.id}}]});
 const create=(sync as any).createSyncPreview;
 const newest=await create(h.db,actor,secret,'wrk-fixture-only',['edition-new'],7500,{signal:new AbortController().signal,fetcher:async()=>Response.json({bookId:'edition-new',book:{progress:100,finishTime:1400,updateTime:1200,readingTime:20000,recordReadingTime:0}})});await commit(newest.token,7501);
 const oldest=await create(h.db,actor,secret,'wrk-fixture-only',['edition-old'],7600,{signal:new AbortController().signal,fetcher:async()=>Response.json({bookId:'edition-old',book:{progress:1,updateTime:900,readingTime:500,recordReadingTime:0,isStartReading:1}})});await commit(oldest.token,7601);
 expect(await run('get_personal_shelf_entry',{p_entry_id:e.id})).toMatchObject({status:'read',externalSeconds:20000,amberSeconds:20000,externalProgress:100});
 await run('delete_shelf_entries',{p_entry_ids:[e.id]});
});
it('permanent deletion clears synced time and prevents a pending preview from resurrecting it',async()=>{
 const pending=await preview(30000,8000);await run('delete_shelf_entries',{p_entry_ids:[entry.id]});
 await expect(commit(pending.token,8001)).rejects.toThrow('SYNC_PREVIEW_CHANGED');
 expect(await h.db.prepare('SELECT COUNT(*) n FROM weread_book_progress').first('n')).toBe(0);
 expect(await executeBooks(h.db,actor,{method:'my_book_shelf',args:{}},8002)).toEqual([]);
});

it('previews a matching file without binding until confirmed and skips identical snapshots',async()=>{
 const file=normalizeCandidate({title:'已有书',author:'作者',isbn:'9780306406157'},'file',0);
 const added=await run('import_shelf_batch',{p_request_id:'existing-file',p_rows:[{candidate:file,choice:{rowId:file.rowId,action:'new',status:'want',targetId:null}}]});
 const id=added.items[0].id;
 const book=normalizeCandidate({title:'已有书',author:'作者',externalId:'wx-existing'},'weread',0);
 const [match]=await run('preview_shelf_import',{p_rows:[book]});
 expect(match.candidates[0].id).toBe(id);
 const check=(seconds:number,who=actor)=>sync.createSyncPreview(h.db,who,'secret','wrk-test',['wx-existing'],10000+seconds,{
  signal:new AbortController().signal,fetcher:async()=>Response.json({book:{progress:42,readingTime:seconds,updateTime:900}})
 },[id]);
 await expect(check(230,{...actor,userId:'other'})).rejects.toThrow('FORBIDDEN');
 const initial=await check(230);
 expect(initial.rows[0]).toMatchObject({previousStatus:'want',status:'reading',seconds:230,linkOnConfirm:true});
 expect(await run('my_weread_sync_targets')).toEqual([]);
 await sync.commitWereadSync(h.db,actor,'secret',initial.token,10231);
 expect((await check(231)).rows[0].previousSeconds).toBe(230);
 expect((await check(230)).rows).toEqual([]);
 expect((await run('my_weread_sync_targets'))[0]).toMatchObject({entryId:id,status:'reading',externalSeconds:230});
});

it('links a unique existing book without importing progress or replacing local data',async()=>{
 const file=normalizeCandidate({title:'保留书目',author:'作者',intro:'我的简介',isbn:'9780306406157'},'file',0);
 const added=await run('import_shelf_batch',{p_request_id:'keep-file',p_rows:[{candidate:file,choice:{rowId:file.rowId,action:'new',status:'read',targetId:null}}]});
 const id=added.items[0].id;
 const snapshot=()=>h.db.prepare('SELECT * FROM shelf_entries WHERE id=?').bind(id).first();
 const before=await snapshot();
 const candidate=normalizeCandidate({title:'保留书目',author:'作者',externalId:'wx-link-only',intro:'不同简介',externalProgress:72,externalReadAt:'2026-01-01',sourcePrivate:true},'weread',1);
 const match=async()=>(await run('preview_shelf_import',{p_rows:[candidate]}))[0];
 const m=await match();
 const choice=initialImportChoice(candidate,m,false);
 expect(choice).toMatchObject({action:'link',targetId:id});
 expect(initialImportChoice(candidate,{...m,candidates:[...m.candidates,...m.candidates]},false).action).toBe('skip');
 const pending=await sync.createSyncPreview(h.db,actor,'secret','wrk-test',['wx-link-only'],12000,{
  signal:new AbortController().signal,fetcher:async()=>Response.json({book:{progress:72,readingTime:321,updateTime:900}})
 },[id]);
 expect(pending.rows[0].linkOnConfirm).toBe(true);
 const request={p_request_id:'link-only',p_rows:[{candidate,choice}]};
 await expect(run('import_shelf_batch',request,{...actor,userId:'other'})).rejects.toThrow('FORBIDDEN');
 const result=await run('import_shelf_batch',request);
 expect(result).toMatchObject({added:0,updated:0});
 expect(await run('import_shelf_batch',request)).toEqual(result);
 expect(await snapshot()).toEqual(before);
 expect(initialImportChoice(candidate,await match(),false).action).toBe('skip');
 expect(await h.db.prepare("SELECT external_progress,source_private FROM shelf_sources WHERE entry_id=? AND provider='weread'").bind(id).first()).toEqual({external_progress:null,source_private:1});
 expect(await run('my_weread_sync_targets')).toContainEqual({entryId:id,externalId:'wx-link-only',title:'保留书目',status:'read',lastReadAt:null,externalSeconds:0});
 await sync.commitWereadSync(h.db,actor,'secret',pending.token,12001);
 expect(await run('my_weread_sync_targets')).toContainEqual(expect.objectContaining({entryId:id,externalId:'wx-link-only',externalSeconds:321}));
 expect((await snapshot())?.metadata).toEqual(before?.metadata);
});
