import {expect,it} from 'vitest';
import {createHarness} from './harness';
import type {ShelfItem} from '../../src/lib/bookshelf/types';
import type {OrganizerProposal} from '../../src/lib/library/book-organizer';

it('checks organizer hosts and saves selected book fields through the Worker and D1',async()=>{
 const key='local-organizer-test-token';
 const excerpt='经核实的版本简介';
 const terms=[{id:'history',kind:'topic',label:'历史',definition:'以历史为主'}];
 const h=await createHarness({outbound:async request=>{
  if(request.url==='https://openlibrary.org/isbn/9780306406157.json'){
   expect(request.headers.get('authorization')).toBeNull();
   return Response.json({key:'/books/OL123M',isbn_13:['9780306406157'],description:excerpt});
  }
  expect(request.url).toBe('https://api.deepseek.com/chat/completions');
  expect(request.headers.get('authorization')).toBe('Bearer '+key);
  const input=await request.json() as {messages:{content:string}[]};
  const content=input.messages[0].content==='Reply with OK.'?'OK':JSON.stringify({useExcerpt:true,tagIds:['history']});
  return Response.json({choices:[{message:{content}}]});
 }});
 try{
  let cookie='';
  async function call(path:string,method='GET',data?:unknown,extra:Record<string,string>={}){
   return h.fetch('http://localhost'+path,{method,headers:{cookie,origin:'http://localhost','content-type':'application/json',...extra},body:data===undefined?undefined:JSON.stringify(data)});
  }
  async function ok<T=unknown>(response:Awaited<ReturnType<typeof call>>,status=200):Promise<T>{
   expect(response.status,await response.clone().text()).toBe(status);
   return await response.json() as T;
  }
  const credentials={email:'organizer@example.test',name:'Organizer',password:'Organizer-test-password-123'};
  await ok(await call('/api/admin/bootstrap','POST',credentials,{'x-bootstrap-secret':'test-bootstrap-secret'}),201);
  const signIn=await call('/api/auth/sign-in/email','POST',credentials);
  expect(signIn.status).toBe(200);
  cookie=signIn.headers.getSetCookie().map(value=>value.split(';')[0]).find(value=>value.startsWith('better-auth.session_token='))!;
  const rpc=async<T=unknown>(method:string,args={})=>(await ok<{data:T}>(await call('/api/rpc','POST',{method,args}))).data;
  await rpc('bootstrap_profile');
  const book=await rpc<ShelfItem>('add_shelf_entry',{p_metadata:{title:'城的历史',author:'测试作者',isbn:'9780306406157'},p_status:'want'});
  const root='/api/library/organizer/';
  expect(await ok(await call(root+'settings'))).toMatchObject({configured:false,terms:[]});
  const invalid=await call(root+'settings','PATCH',{provider:'compatible',baseUrl:'https://unapproved.example/v1',model:'example',key,revision:0,terms});
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({error:{code:'ORGANIZER_ENDPOINT'}});
  const saved=await ok(await call(root+'settings','PATCH',{provider:'deepseek',model:'deepseek-flash',key,revision:0,terms}));
  expect(saved).toMatchObject({configured:true,revision:1,terms});
  expect(saved).not.toHaveProperty('key');
  expect(await h.db.prepare('SELECT credential FROM library_book_organizer').first('credential')).not.toContain(key);
  expect(await ok(await call(root+'test','POST',{}))).toEqual({ok:true});
  const preview=await ok<OrganizerProposal>(await call(root+'generate','POST',{entryId:book.id}));
  expect(preview).toMatchObject({intro:excerpt,tags:terms,evidence:{match:'isbn'}});
  expect(await ok(await call(root+'apply','POST',{token:preview.token,intro:true,tags:false}))).toEqual({intro:'saved',tags:'skipped'});
  expect(await rpc('get_personal_shelf_entry',{p_entry_id:book.id})).toMatchObject({intro:excerpt});
  const details='/api/library/entries/'+book.id+'/details';
  expect(await ok(await call(details))).toMatchObject({tags:[]});
  expect(await ok(await call(root+'apply','POST',{token:preview.token,intro:false,tags:true}))).toEqual({intro:'skipped',tags:'saved'});
  expect(await ok(await call(details))).toMatchObject({tags:['历史']});
 }finally{await h.dispose();}
});
