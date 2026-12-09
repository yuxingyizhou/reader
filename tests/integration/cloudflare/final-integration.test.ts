import {expect,it} from 'vitest';
import {createHarness} from './harness';
it('serializes the last discussion slot and verifies 101 real import rows with lost acknowledgements',async()=>{
 const h=await createHarness();try{
 const auth=await h.fetch('http://localhost/api/auth/sign-in/anonymous',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:'{}'});const cookie=auth.headers.getSetCookie().filter(v=>v.startsWith('better-auth.session_token=')).at(-1)!.split(';')[0];
 const request=(method:string,args:Record<string,unknown>={})=>h.fetch('http://localhost/api/rpc',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json',cookie},body:JSON.stringify({method,args})});
 const rpc=async(method:string,args:Record<string,unknown>={})=>{const r=await request(method,args);expect(r.status,await r.clone().text()).toBe(200);return (await r.json() as any).data;};
 await rpc('bootstrap_profile');expect(await rpc('list_my_rooms')).toEqual([]);
 const book=await rpc('add_book',{p_title:'并发名额测试书',p_author:'测试'});for(let n=0;n<2;n++)await rpc('publish_summary',{p_book_id:book.id,p_body:'正文',p_excerpt:'简介',p_kind:'summary',p_request_id:`initial-${n}`});
 const results=await Promise.all([request('publish_summary',{p_book_id:book.id,p_body:'并发 A',p_excerpt:'简介',p_kind:'summary',p_request_id:'concurrent-A'}),request('publish_summary',{p_book_id:book.id,p_body:'并发 B',p_excerpt:'简介',p_kind:'summary',p_request_id:'concurrent-B'})]);expect(results.map(r=>r.status).sort()).toEqual([200,409]);
 for(let offset=0;offset<101;offset+=50){const rows=Array.from({length:Math.min(50,101-offset)},(_,i)=>{const n=offset+i,rowId=`final-row-${n}`;return {candidate:{rowId,title:`导入书${n}`,author:'作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null,provider:'file',externalId:`source-${n}`,externalReadAt:null,externalProgress:null,sourcePrivate:false,status:'want',issues:[]},choice:{rowId,action:'new',status:'want',targetId:null}};});const args={p_request_id:`final-batch-${offset}`,p_rows:rows};const first=await rpc('import_shelf_batch',args);expect(await rpc('import_shelf_batch',args)).toEqual(first);}
 const shelf=await rpc('my_personal_shelf',{p_page:1});expect(shelf.total).toBe(101);expect(shelf.items).toHaveLength(24);expect(shelf.pages).toBe(5);expect(await h.db.prepare('SELECT COUNT(*) n FROM shelf_import_receipts').first('n')).toBe(3);
 }finally{await h.dispose();}
});
