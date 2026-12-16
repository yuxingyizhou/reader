import {it,expect,vi} from 'vitest';
import {parseShelfFile,exportShelfCsv} from '../../src/lib/bookshelf/files';
import {safeCoverUrl,safeSourceUrl} from '../../src/lib/bookshelf/urls';
import {normalizeCandidate} from '../../src/lib/bookshelf/normalize';
import {runShelfImport} from '../../src/lib/bookshelf/import-runner';
import type {ImportBatchRow} from '../../src/lib/bookshelf/types';
it('keeps official WeRead real covers while rejecting lookalike and insecure hosts',()=>{
 expect(safeCoverUrl('https://res.weread.qq.com/wrepub/cover/example')).toBe('https://res.weread.qq.com/wrepub/cover/example');
 expect(normalizeCandidate({title:'书',author:'人',coverUrl:'https://res.weread.qq.com/wrepub/cover/example'},'weread',0).coverUrl).not.toBeNull();
 for(const url of ['https://res.weread.qq.com.evil.com/cover','https://evil.com/res.weread.qq.com','http://res.weread.qq.com/cover','https://user@res.weread.qq.com/cover'])expect(safeCoverUrl(url)).toBeNull();
});
it('fits the complete import RPC envelope at the Unicode byte boundary',async()=>{
 const rows:ImportBatchRow[]=Array.from({length:31},(_,i)=>({candidate:normalizeCandidate({title:`书${i}`,author:'人',intro:'😀'.repeat(4000)},'file',i),choice:{rowId:String(i),action:'new',status:'want',targetId:null}}));
 const bytes=()=>new TextEncoder().encode(JSON.stringify(rows)).length;
 rows[0].candidate.intro=rows[0].candidate.intro!.slice(0,-2*Math.ceil((bytes()-499980)/4));
 expect(bytes()).toBeGreaterThan(499896);expect(bytes()).toBeLessThanOrEqual(500000);
 const progress=await runShelfImport(rows,null,async(id,batch)=>{expect(new TextEncoder().encode(JSON.stringify({method:'import_shelf_batch',args:{p_request_id:id,p_rows:batch}})).length).toBeLessThanOrEqual(500000);return {requestId:id,added:batch.length,updated:0,skipped:0,items:[]};},new AbortController().signal,()=>{});
 expect(progress.completed).toBe(31);
});
it('parses BOM, quoted multiline CSV and Goodreads IDs without coercion',()=>{
 const p=parseShelfFile('\ufeffTitle,Author,Book Id,Exclusive Shelf,ISBN13\n"带,逗号\n的书",作者,000123,to-read,9780141187761','csv');
 expect(p.items[0]).toMatchObject({title:'带,逗号\n的书',externalId:'000123',status:'want',provider:'goodreads',issues:[]});
 expect(()=>parseShelfFile('title,author\n"unclosed,author','csv')).toThrow('INVALID_CSV');
});
it('rejects byte/item overflow, malformed or unknown JSON and validates ISBN/required fields',()=>{
 expect(()=>parseShelfFile('x'.repeat(2000001),'csv')).toThrow('FILE_TOO_LARGE');
 expect(()=>parseShelfFile(JSON.stringify(Array.from({length:501},()=>({title:'书',author:'人'}))),'json')).toThrow('TOO_MANY_ITEMS');
 expect(()=>parseShelfFile('{"unrelated":[]}','json')).toThrow('INVALID_JSON');
 expect(()=>parseShelfFile('[{"title":"书","author":"人","password":"secret"}]','json')).toThrow('UNKNOWN_FIELD');
 expect(normalizeCandidate({title:'书'},'file',0).issues).toContain('请填写作者');
 expect(normalizeCandidate({title:'书',author:'人',isbn:'1234567890'},'file',0).issues).toContain('ISBN 无效');
});
it('has stable file identity, separates editions/authors and validates external links',()=>{
 const a=normalizeCandidate({title:'书',author:'人'},'file',0),b=normalizeCandidate({title:'书',author:'人'},'file',1);
 expect(a.externalId).toBe(b.externalId);expect(a.externalId).not.toBe(normalizeCandidate({title:'书',author:'另一人'},'file',0).externalId);
 expect(safeSourceUrl('https://weread.qq.com@evil.com/x')).toBeNull();expect(safeSourceUrl('javascript:alert(1)')).toBeNull();
 expect(safeCoverUrl('https://evil.com/a.png')).toBeNull();expect(safeCoverUrl('https://mmbiz.qpic.cn/x')).not.toBeNull();
 expect(exportShelfCsv([{...a,id:'id',bookId:null,status:'want',source:'file',addedAt:'',lastReadAt:null,seconds:0,amberCreatedAt:null,title:'=1+1'}])).toContain("'=1+1");
});
it('keeps the lost ACK batch ID and counters on retry, stops at abort, never sends over 50',async()=>{
 const rows=Array.from({length:101},(_,i)=>({candidate:normalizeCandidate({title:`书${i}`,author:'人'},'file',i),choice:{rowId:String(i),action:'new' as const,status:'want' as const,targetId:null}}));
 const cache=new Map(),ids:string[]=[],ac=new AbortController();let fail=true;
 const send=async(id:string,batch:ImportBatchRow[])=>{ids.push(id);expect(batch.length).toBeLessThanOrEqual(50);const out=cache.get(id)||{requestId:id,added:batch.length,updated:0,skipped:0,items:[]};cache.set(id,out);if(cache.size===2&&fail){fail=false;throw Error('lost ack');}return out;};
 const first=await runShelfImport(rows,null,send,ac.signal,()=>{});expect(first.completed).toBe(50);expect(first.pending?.offset).toBe(50);
 const second=await runShelfImport(rows,first.pending,send,ac.signal,()=>{});expect(second.completed).toBe(101);expect(second.added).toBe(101);expect(ids[1]).toBe(ids[2]);expect(cache.size).toBe(3);
 ac.abort();expect((await runShelfImport(rows,null,send,ac.signal,()=>{})).completed).toBe(0);
});
it('splits Unicode metadata at the SQL byte cap instead of failing a valid 50-book batch',async()=>{
 const rows:ImportBatchRow[]=Array.from({length:50},(_,i)=>({candidate:normalizeCandidate({title:`书${i}`,author:'人',intro:'字'.repeat(4000)},'file',i),choice:{rowId:String(i),action:'new',status:'want',targetId:null}}));let sent=0;
 const p=await runShelfImport(rows,null,async(id,batch)=>{expect(new TextEncoder().encode(JSON.stringify(batch)).byteLength).toBeLessThanOrEqual(500000);sent++;return {requestId:id,added:batch.length,updated:0,skipped:0,items:[]};},new AbortController().signal,()=>{});
 expect(p.completed).toBe(50);expect(sent).toBeGreaterThan(1);
});

it('imports 122 books on plain HTTP and reuses the pending ID after a lost reply',async()=>{
 const rows:ImportBatchRow[]=Array.from({length:122},(_,i)=>({candidate:normalizeCandidate({title:'书'+i,author:'人'},'file',i),choice:{rowId:String(i),action:'new',status:'read',targetId:null}}));
 const ids:string[]=[];
 const send=async(id:string,batch:ImportBatchRow[])=>{
  ids.push(id);
  if(ids.length===2)throw Error('lost reply');
  return {requestId:id,added:batch.length,updated:0,skipped:0,items:[]};
 };
 vi.stubGlobal('crypto',{getRandomValues:crypto.getRandomValues.bind(crypto)});
 try{
  const signal=new AbortController().signal;
  const first=await runShelfImport(rows,null,send,signal,()=>{});
  expect(first.completed).toBe(50);
  const result=await runShelfImport(rows,first.pending,send,signal,()=>{});
  expect(result.added).toBe(122);
  expect(ids[1]).toBe(ids[2]);
  expect(new Set(ids).size).toBe(3);
  for(const id of ids)expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 }finally{vi.unstubAllGlobals();}
});
