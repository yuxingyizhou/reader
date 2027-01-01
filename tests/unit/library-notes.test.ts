import {expect,it} from 'vitest';
import {fetchNotes,mergeNotes} from '../../src/server/cloudflare/library/notes';
import {sanitizePublicLibrary} from '../../src/server/cloudflare/library/publications';

it('preserves local text and requires consent again when upstream changes a line',()=>{
 const lines=(markText:string)=>({updated:[{bookmarkId:1,markText}]});
 const [n]=mergeNotes([],lines('first'),'book',1);
 const prev={...n,comment:'mine',shared:true};
 expect(mergeNotes([prev],lines('first'),'book',2)).toEqual([{...prev,fetched:2}]);
 expect(mergeNotes([prev],lines('changed'),'book',2)[0]).toMatchObject({shared:false,comment:'mine'});
 expect(()=>mergeNotes([prev],{},'book',2)).toThrow();
});
it('pages personal reviews with lowercase bookid and rejects repeated cursors',async()=>{
 const calls:any[]=[];
 const mock=async(_:unknown,init?:RequestInit)=>{
  const body=JSON.parse(String(init?.body));calls.push(body);
  return Response.json(body.bookid?{reviews:[],synckey:1,hasMore:!body.synckey}:{updated:[],books:[{bookId:1,sort:7}],hasMore:true});
 };
 const signal=new AbortController().signal;
 await fetchNotes('test','9','sync',signal,mock);
 expect(calls.map(c=>c.api_name)).toEqual(['/review/list/mine','/review/list/mine','/book/bookmarklist','/book/readinfo']);
 expect(calls[1]).toMatchObject({bookid:'9',synckey:1});
 await expect(fetchNotes('test','','notebooks',signal,mock)).rejects.toThrow('UPSTREAM_INVALID');
});
it('whitelists public fields only with separate grants',()=>{
 const data={books:[{title:'test',author:'',status:'read',rating:4,progress:5}],content:[],starred:[],highlights:[{text:'secret'}]};
 expect(sanitizePublicLibrary(data).books[0]).toEqual({title:'test',author:''});
 const allowed=sanitizePublicLibrary(data,false,true,{articles:false,subscriptions:false,reading:false,bookStatus:true,bookRating:true});
 expect(allowed.books[0]).toEqual({title:'test',author:'',status:'read',rating:4});
 expect(allowed.highlights).toBeUndefined();expect(allowed.starred).toBeUndefined();
});

it('drops upstream identity, separates popular excerpts and filters risky links',async()=>{
 const {sanitizeStars}=await import('../../src/server/cloudflare/library/public-stars');
 const item={bookId:'9',bookmarkId:9,markText:'sample',userVid:'never-display',totalCount:22};
 const result=mergeNotes([],{items:[item]},'9',1);
 expect(result[0]).toMatchObject({heat:22,kind:'popular',shared:false});
 expect(JSON.stringify(result)).not.toContain('never-display');
 expect(()=>mergeNotes(result,{items:[item]},'8',2)).toThrow();
 const article={source:'a'.repeat(24),title:'sample',sourceTitle:'source',body:'private'};
 const links=sanitizeStars(['https://example.com/story','https://example.com/?token=123','javascript:alert(1)','http://localhost/'].map((url,i)=>({...article,title:String(i),url})));
 expect(links.map(a=>a.url)).toEqual(['https://example.com/story',undefined,undefined,undefined]);
 expect(JSON.stringify(links)).not.toContain('private');
});
it('keeps old records on a rate limit and limits popular excerpts to a single page',async()=>{
 const signal=new AbortController().signal;
 await expect(fetchNotes('test','9','sync',signal,async()=>new Response(null,{status:429}))).rejects.toThrow('UPSTREAM_RATE_LIMITED');
 const result=await fetchNotes('test','9','popular',signal,async()=>Response.json({items:Array(22).fill({})}));
 expect(result.items).toHaveLength(20);
});
