import {afterAll,beforeAll,expect,it} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,cookie='',calls:string[]=[],malicious=false,unavailable=false;
beforeAll(async()=>{
 h=await createHarness({outbound:async request=>{
  const url=new URL(request.url);calls.push(url.href);expect(request.headers.get('cookie')).toBeNull();expect(request.headers.get('authorization')).toBeNull();expect(request.headers.get('user-agent')).toContain('Reader');
  if(unavailable)return new Response('PRIVATE_UPSTREAM_FAILURE',{status:502});
  if(url.pathname.includes('9787201112695'))return new Response('missing',{status:404});
  if(url.pathname.startsWith('/isbn/'))return new Response(null,{status:302,headers:{location:malicious?'https://evil.test/private':'/books/OL7353617M.json'}});
  if(url.pathname.startsWith('/books/'))return Response.json({key:'/books/OL7353617M',title:'Fantastic Mr. Fox',authors:[{key:'/authors/OL34184A'}],covers:[-1,15152634],works:[{key:'/works/OL45804W'}]});
  if(url.pathname==='/authors/OL34184A.json')return Response.json({name:'Roald Dahl',email:'PRIVATE'});
  throw Error('Unexpected upstream URL');
 }});
 const guest=await h.fetch('http://localhost/api/auth/sign-in/anonymous',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:'{}'});expect(guest.status).toBe(200);
 cookie=guest.headers.getSetCookie().map(x=>x.split(';')[0]).filter(x=>x.startsWith('better-auth.session_token=')).at(-1)!;
});afterAll(()=>h?.dispose());
const lookup=(isbn:string,session=cookie,origin='http://localhost',extra={})=>h.fetch('http://localhost/api/bookshelf/isbn',{method:'POST',headers:{cookie:session,origin,'content-type':'application/json'},body:JSON.stringify({isbn,...extra})});
it('requires a session, origin, valid checksum and only ISBN input',async()=>{
 expect((await lookup('9780140328721','')).status).toBe(401);expect((await lookup('9780140328721',cookie,'https://evil.test')).status).toBe(403);expect((await lookup('9780140328722')).status).toBe(400);expect((await lookup('9780140328721',cookie,'http://localhost',{url:'https://evil.test'})).status).toBe(400);expect(calls).toEqual([]);
});
it('looks up edition and authors, returns Cover ID without private fields, and caches across requests',async()=>{
 const response=await lookup('978-0-140-32872-1');expect(response.status,await response.clone().text()).toBe(200);const result=await response.json();expect(result).toMatchObject({found:true,isbn:'9780140328721',title:'Fantastic Mr. Fox',author:'Roald Dahl',openLibraryCoverId:15152634,openLibraryEditionId:'OL7353617M',openLibraryWorkId:'OL45804W'});expect(JSON.stringify(result)).not.toContain('PRIVATE');expect(calls).toHaveLength(3);
 const repeat=await lookup('9780140328721');expect(await repeat.json()).toEqual(result);expect(calls).toHaveLength(3);
});
it('returns not found for missing ISBN and caches misses without making up a cover',async()=>{
 const result=await lookup('9787201112695');expect(result.status).toBe(200);expect(await result.json()).toEqual({found:false,isbn:'9787201112695'});const n=calls.length;expect(await (await lookup('9787201112695')).json()).toEqual({found:false,isbn:'9787201112695'});expect(calls).toHaveLength(n);
});
it('blocks external redirects and never sends the session to Open Library',async()=>{
 malicious=true;const response=await lookup('9780141187761');expect(response.status).toBe(502);expect(await response.text()).toContain('OPEN_LIBRARY_INVALID');expect(calls.every(x=>new URL(x).hostname==='openlibrary.org')).toBe(true);malicious=false;
});
it('does not cache upstream failures',async()=>{
 unavailable=true;const failed=await lookup('9780747532699');expect(failed.status).toBe(502);expect(await failed.text()).not.toContain('PRIVATE');unavailable=false;const retry=await lookup('9780747532699');expect(retry.status,await retry.clone().text()).toBe(200);
});
