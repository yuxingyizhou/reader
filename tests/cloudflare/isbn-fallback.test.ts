import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',calls:Request[]=[],mode='missing';
const primary={key:'/books/OL7353617M',title:'Primary title',authors:[{key:'/authors/OL34184A'}],covers:[15152634]};
const vendor=(isbn:string)=>({status:0,msg:'PRIVATE_UPSTREAM',result:{isbn,title:'中文书名',author:'中文作者',pic:'http://pic1.jisuapi.cn/isbn/upload/1b/816fc1de06b808.jpg',appcode:'PRIVATE_UPSTREAM'}});
beforeAll(async()=>{
 h=await createHarness({isbnAppcode:'fixture-appcode-not-a-real-key',outbound:async request=>{
  calls.push(request);const url=new URL(request.url);
  if(url.hostname==='openlibrary.org'){
   expect(request.headers.get('authorization')).toBeNull();
   if(mode==='primary-failure')return new Response('PRIVATE_UPSTREAM',{status:503});
   if(url.pathname.startsWith('/authors/'))return Response.json({name:'Primary author'});
   return mode==='complete'?Response.json(primary):mode.startsWith('partial')?Response.json({...primary,authors:[],covers:[]}):new Response('',{status:404});
  }
  expect(url.origin+url.pathname).toBe('https://jisuisbn.market.alicloudapi.com/isbn/query');
  expect(request.headers.get('authorization')).toBe('APPCODE fixture-appcode-not-a-real-key');
  expect(request.headers.get('cookie')).toBeNull();
  if(mode==='quota'||mode==='partial-failure')return new Response('PRIVATE_UPSTREAM',{status:403});
  if(mode==='redirect')return new Response(null,{status:302,headers:{location:'https://evil.test/collect'}});
  const data=vendor(url.searchParams.get('isbn')!);
  if(mode==='wrong-isbn')data.result.isbn='9780747532699';
  if(mode==='unsafe-cover')data.result.pic='https://evil.test/private.jpg';
  return Response.json(data);
 }});
 const guest=await h.fetch('http://localhost/api/auth/sign-in/anonymous',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:'{}'});
 cookie=guest.headers.getSetCookie().map(x=>x.split(';')[0]).filter(x=>x.startsWith('better-auth.session_token=')).at(-1)!;
});afterAll(()=>h?.dispose());
const lookup=(isbn:string)=>h.fetch('http://localhost/api/bookshelf/isbn',{method:'POST',headers:{cookie,origin:'http://localhost','content-type':'application/json'},body:JSON.stringify({isbn})});
const jisuCalls=()=>calls.filter(r=>new URL(r.url).hostname==='jisuisbn.market.alicloudapi.com');
it('does not spend fallback quota when Open Library has all required metadata',async()=>{
 mode='complete';const r=await lookup('9780140328721');expect(r.status).toBe(200);expect(await r.json()).toMatchObject({title:'Primary title',author:'Primary author',openLibraryCoverId:15152634});expect(jisuCalls()).toHaveLength(0);
});
it('falls back after an Open Library miss, upgrades approved cover HTTPS, sanitizes and caches',async()=>{
 mode='missing';const r=await lookup('9787212058937');expect(r.status,await r.clone().text()).toBe(200);const data=await r.json();expect(data).toMatchObject({found:true,isbn:'9787212058937',title:'中文书名',author:'中文作者',coverUrl:'https://pic1.jisuapi.cn/isbn/upload/1b/816fc1de06b808.jpg',openLibraryCoverId:null,provider:'jisu'});expect(JSON.stringify(data)).not.toMatch(/PRIVATE_UPSTREAM|fixture-appcode/);
 const before=jisuCalls().length;expect(await (await lookup('9787212058937')).json()).toEqual(data);expect(jisuCalls()).toHaveLength(before);
});
it('fills missing author and cover but retains an existing Open Library title and edition',async()=>{
 mode='partial';const r=await lookup('9780141187761');expect(r.status).toBe(200);expect(await r.json()).toMatchObject({found:true,title:'Primary title',author:'中文作者',openLibraryEditionId:'OL7353617M',coverUrl:'https://pic1.jisuapi.cn/isbn/upload/1b/816fc1de06b808.jpg'});
});
it('can fall back when Open Library is unavailable',async()=>{
 mode='primary-failure';const r=await lookup('9780061120084');expect(r.status).toBe(200);expect(await r.json()).toMatchObject({found:true,title:'中文书名',provider:'jisu'});
});
it('keeps available primary metadata on a quota error and never returns raw upstream errors',async()=>{
 mode='partial-failure';const r=await lookup('9780747532699');expect(r.status).toBe(200);const data=await r.json();expect(data).toMatchObject({found:true,title:'Primary title',author:'',openLibraryCoverId:null});expect(JSON.stringify(data)).not.toContain('PRIVATE_UPSTREAM');
});
it('rejects mismatched ISBNs, does not follow redirects, and does not leak errors or credentials',async()=>{
 mode='wrong-isbn';const wrong=await lookup('9780306406157');expect(wrong.status).toBe(502);expect(await wrong.text()).not.toMatch(/PRIVATE_UPSTREAM|fixture-appcode/);
 mode='redirect';const redirect=await lookup('9787511024817');expect(redirect.status).toBe(502);expect(calls.every(r=>['openlibrary.org','jisuisbn.market.alicloudapi.com'].includes(new URL(r.url).hostname))).toBe(true);
});
it('discards unsafe cover URLs while still returning usable title and author',async()=>{
 mode='unsafe-cover';const r=await lookup('9787544716680');expect(r.status).toBe(200);const data=await r.json();expect(data).toMatchObject({found:true,title:'中文书名',coverUrl:null});expect(JSON.stringify(data)).not.toContain('evil.test');
});
it('retains incomplete primary author warnings when fallback only adds a cover, and retries sooner',async()=>{
 const isbn='9780131103627',warning='作者资料不完整，请核对或手动补充。';mode='partial';
 const cached={found:true,isbn,title:'Primary title',author:'One of two authors',openLibraryCoverId:null,openLibraryEditionId:'OL7353617M',openLibraryWorkId:null,warnings:[warning]};
 await h.db.prepare('INSERT INTO open_library_cache(cache_key,data,expires_at) VALUES(?,?,?)').bind('isbn:'+isbn,JSON.stringify(cached),Date.now()+3600000).run();
 const r=await lookup(isbn);expect(r.status).toBe(200);const data=await r.json() as {author:string;warnings:string[]};expect(data.author).toBe(cached.author);expect(data.warnings).toContain(warning);
 const row=await h.db.prepare('SELECT expires_at FROM open_library_cache WHERE cache_key=?').bind('isbn:jisu-v1:'+isbn).first<{expires_at:number}>();expect(row!.expires_at-Date.now()).toBeLessThanOrEqual(3600000);
});
