import {expect,it} from 'vitest';
import {createHarness} from './harness';
import type {ShelfItem} from '../../../src/lib/bookshelf/types';
import type {OrganizerProposal,OrganizerSettings} from '../../../src/lib/library/book-organizer';

it('validates evidence, conditionally writes, refreshes an existing publication, and rolls back through Worker and D1',async()=>{
 const key='local-organizer-test-token';
 const excerpt='没有公开许可的 Open Library 文案';
 const terms=[
  {id:'history',kind:'category',label:'历史与传记',definition:'以历史为主'},
  {id:'cities',kind:'topic',label:'城市',definition:'讨论城市变迁'}
 ];
 let requests=0, modelRecommendations=0, invalidOutput=false;
 const h=await createHarness({outbound:async request=>{
  const url=new URL(request.url);
  if(url.hostname==='api.typesafe.ai'){
   modelRecommendations++;
   const criteria=(await request.json() as any).questions.recommendation.criteria;
   expect(criteria.b0.intro).toBe('');
   expect(criteria.b0.title).toBe('城的历史');
   return Response.json({answers:{recommendation:{type:'choice',probabilities:{b0:1}}}});
  }
  if(url.hostname==='www.wikidata.org')return Response.json({search:[]});
  if(url.hostname==='openlibrary.org'){
   requests++;
   expect(request.headers.get('authorization')).toBeNull();
   if(url.pathname==='/isbn/9780306406157.json'){
    return Response.json({key:'/books/OL123M',title:'城的历史',authors:[{key:'/authors/OL123A'}],
     isbn_13:['9780306406157'],description:excerpt,subjects:['Urban history']});
   }
   if(url.pathname==='/isbn/9780140328721.json')return Response.json({key:'/books/OL124M',title:'相异的书名',authors:[{key:'/authors/OL123A'}],isbn_13:['9780140328721']});
   if(url.pathname==='/authors/OL123A.json')return Response.json({name:'测试作者'});
  }
  expect(request.url).toBe('https://api.deepseek.com/chat/completions');
  expect(request.headers.get('authorization')).toBe('Bearer '+key);
  const input=await request.json() as {messages:{content:string}[]};
  const prompt=input.messages[1]?.content;
  if(prompt){
   expect(prompt).not.toContain(excerpt);
   expect(prompt).not.toContain('授权文案只用于展示');
   expect(prompt).not.toContain('授权说明');
  }
  const content=input.messages[0].content==='Reply with OK.'?'OK':JSON.stringify({categoryId:'category-history',tagIds:invalidOutput?['unknown']:['cities']});
  return Response.json({choices:[{message:{content}}]});
 }});
 try{
  let cookie='';
  function call(path:string,method='GET',data?:unknown,extra:Record<string,string>={}){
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
  const add=(title='城的历史',isbn:string|null='9780306406157')=>rpc<ShelfItem>('add_shelf_entry',{p_metadata:{title,author:'测试作者',isbn},p_status:'want'});
  const book=await add(),root='/api/library/organizer/',details='/api/library/entries/'+book.id+'/details';
  const initial=await ok<OrganizerSettings>(await call(root+'settings'));
  expect(initial).toMatchObject({configured:false,autoFill:false,autoPublish:false,pilotVerified:false});
  expect(initial.terms.filter(term=>term.kind==='category')).toHaveLength(6);
  expect(initial.terms.filter(term=>term.kind==='topic')).toHaveLength(48);
  const settings={provider:'deepseek',model:'deepseek-flash',revision:0,terms,key};
  expect(await ok(await call(root+'settings','PATCH',{...settings,provider:'compatible',baseUrl:'https://unapproved.example/v1'}),400))
   .toMatchObject({error:{code:'ORGANIZER_ENDPOINT'}});
  await ok(await call(root+'settings','PATCH',{...settings,autoFill:true}),409);
  const saved=await ok(await call(root+'settings','PATCH',settings));
  expect(saved).toMatchObject({configured:true,revision:1,terms:expect.arrayContaining([terms[1]])});
  expect(saved).not.toHaveProperty('key');
  expect(await h.db.prepare('SELECT credential FROM library_book_organizer').first('credential')).not.toContain(key);
  expect(await ok(await call(root+'test','POST',{}))).toEqual({ok:true});

  const plan=await ok<OrganizerProposal>(await call(root+'generate','POST',{entryId:book.id}));
  expect(plan).toMatchObject({intro:null,category:{label:'历史',id:'category-history'},tags:[terms[1]],edition:{id:'OL123M'}});
  invalidOutput=true;
  expect(await ok(await call(root+'generate','POST',{entryId:book.id}),400)).toMatchObject({error:{code:'ORGANIZER_OUTPUT'}});
  invalidOutput=false;
  expect(await h.db.prepare('SELECT count(*) n FROM library_organizer_audits').first('n')).toBe(0);
  expect(await rpc('get_personal_shelf_entry',{p_entry_id:book.id})).toMatchObject({intro:null});
  expect(await ok(await call(details))).toMatchObject({category:null,tags:[]});

  const owner=await h.db.prepare('SELECT user_id FROM shelf_entries WHERE id=?').bind(book.id).first<string>('user_id');
  const slug='11111111-1111-4111-8111-111111111111';
  await h.db.prepare('INSERT INTO library_publications(owner_id,id,slug,enabled,revision,snapshot_json,selection_json,published_at) VALUES(?,?,?,1,1,?,?,?)')
   .bind(owner,crypto.randomUUID(),slug,JSON.stringify({version:1,books:[{title:book.title,author:book.author,isbn:book.isbn,intro:null,category:null}],content:[]}),
    JSON.stringify({entryIds:[book.id],contentIds:[],fields:['category'],includeProfile:false}),Date.now()).run();
  await h.db.prepare('UPDATE library_organizer_automation SET pilot_verified_at=?,auto_publish=1 WHERE owner_id=?')
   .bind(Date.now(),owner).run();
  const authorization={description:'授权文案只用于展示',credit:'测试出版社',url:'https://publisher.example/book',licenseUrl:'https://publisher.example/terms',confirmed:true};
  const proposal=await ok<OrganizerProposal>(await call(root+'generate','POST',{entryId:book.id,authorization}));
  expect(proposal.intro).toContain(authorization.credit);
  expect(requests).toBe(2);
  const publicPath='/api/public/library/'+slug;
  expect(await ok(await call(publicPath))).toMatchObject({books:[{intro:null,category:null}]});
  const accepted=await ok<{auditId:string}>(await call(root+'apply','POST',{token:proposal.token,intro:true,category:true,tags:true}));
  expect(accepted).toMatchObject({intro:'saved',category:'saved',tags:'saved'});
  expect(await ok(await call(details))).toMatchObject({category:'历史',tags:['城市']});
  const publicBook=(await ok<{books:Record<string,unknown>[]}>(await call(publicPath))).books[0];
  expect(publicBook).toMatchObject({title:book.title,intro:proposal.intro,category:'历史'});
  expect(publicBook).not.toHaveProperty('tags');
  await ok(await call('/api/library/jev','PATCH',{apiKey:'fixture-jev',expectedRevision:0,enabled:true,publicEnabled:true}));
  await ok(await call(publicPath+'/recommend','POST',{query:'城的历史'}));
  await ok(await call('/api/library/search','POST',{query:'城的历史'}));
  expect(modelRecommendations).toBe(2);
  expect(await ok(await call(root+'receipt?id='+accepted.auditId))).toMatchObject({evidence:{vocabularyRevision:1,sources:expect.arrayContaining([{url:authorization.url,license:'public-display-permitted',credit:authorization.credit,licenseUrl:authorization.licenseUrl}])}});

  expect(await ok(await call(root+'withdraw','POST',{id:accepted.auditId,url:authorization.url}))).toEqual({withdrawn:true});
  expect(await ok(await call(publicPath))).toMatchObject({books:[{intro:null,category:'历史'}]});
  expect(await ok(await call(root+'generate','POST',{entryId:book.id,authorization}),409)).toMatchObject({error:{code:'ORGANIZER_SOURCE_WITHDRAWN'}});
  const detail=await ok<{revision:number}>(await call(details));
  await ok(await call(details,'PATCH',{expectedRevision:detail.revision,tags:['用户手填']}));
  expect(await ok(await call(root+'undo','POST',{id:accepted.auditId}))).toEqual({restored:2,publicRestored:2});
  expect(await ok(await call(root+'undo','POST',{id:accepted.auditId}))).toEqual({restored:0,publicRestored:0});
  expect(await ok(await call(details))).toMatchObject({category:null,tags:['用户手填']});
  expect(await ok(await call(publicPath))).toMatchObject({books:[{intro:null,category:null}]});
  expect(await ok(await call(root+'locks?entryId='+book.id))).toMatchObject({locked:expect.arrayContaining(['intro','category'])});

  const privateBook=await add('另一个 ISBN 的书','9780140328721');
  const ambiguous=await ok<OrganizerProposal>(await call(root+'generate','POST',{entryId:privateBook.id}));
  expect(ambiguous).toMatchObject({status:'needs_review',intro:null,token:''});
  expect(await ok(await call(root+'pilot','POST',{samples:[]} ),409)).toMatchObject({error:{code:'ORGANIZER_PILOT_SAMPLE'}});
  expect(await ok(await call(root+'batch-preview','POST',{}))).toMatchObject({total:1,cacheOnly:false});
  await ok(await call(root+'queue','POST',{}));
  await ok(await call(root+'queue','POST',{}));
  expect(await h.db.prepare('SELECT count(*) n FROM library_organizer_jobs').first('n')).toBe(1);
  await Promise.all([ok(await call('/__test/organizer-cron')),ok(await call('/__test/organizer-cron'))]);
  expect(await ok(await call(root+'activity'))).toMatchObject({pending:0,jobs:[{entryId:privateBook.id,status:'needs_review'}]});
  expect((await ok<{books:unknown[]}>(await call(publicPath))).books).toHaveLength(1);

  await ok(await call(root+'settings','PATCH',{...settings,key:undefined,revision:1,autoFill:true,autoPublish:true}));
  const added=await add('自动队列测试',null);
  expect(await h.db.prepare('SELECT automatic FROM library_organizer_jobs WHERE entry_id=?').bind(added.id).first('automatic')).toBe(1);
 }finally{await h.dispose();}
},30000);
