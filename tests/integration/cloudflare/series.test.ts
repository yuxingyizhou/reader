import {expect,it} from 'vitest';
import {createHarness} from './harness';
import {pairSeriesFiles} from '../../../src/lib/series/pairing';
import type {SeriesDetail,SeriesPreview} from '../../../src/lib/series/types';

it('parses compact lecture numbers without guessing numbers for bonus episodes',()=>{
 const groups=pairSeriesFiles(['wwg-0719丨059《策略》之三','wwg-0510丨问答：方法'].map(name=>({
  name:name+'.pdf',path:'/'+name+'.pdf',bytes:10,stamp:null,kind:'pdf'
 })));
 expect(groups.map(g=>[g.number,g.title])).toEqual([[59,'《策略》之三'],[null,'问答：方法']]);
});

it('imports a private course with reviewed duplicates, authenticated ranges and concurrency-safe progress',async()=>{
 const credential={origin:'https://list.example',username:'fixture-reader',password:'fixture-password'};
 const folder='/万维钢·《现代思维⼯具100讲》';
 const stem='wwg-0318 丨 000 丨 发刊词';
 const pdf=stem+'.pdf',audio=stem+'.mp3',copy=stem+' (1).pdf',bonus='wwg-0318 丨 000 丨 特别放送.pdf';
 let files=[pdf,copy,audio,bonus];
 let redirect='https://media.example/file?private=fixture',rangeMode=true,davReads=0,redirectReads=0,dropNext=false;
 const rangeData=new Uint8Array(256).map((_,index)=>index);
 const xmlElement=(path:string,collection=false)=>
  '<response><href>/dav'+path.split('/').map(encodeURIComponent).join('/')+(collection?'/':'')+
  '</href><propstat><prop><resourcetype>'+(collection?'<collection/>':'')+
  '</resourcetype><getcontentlength>256</getcontentlength><getetag>"v1"</getetag></prop>'+
  '<status>HTTP/1.1 200 OK</status></propstat></response>';
 const h=await createHarness({
  seriesOrigins:credential.origin,seriesRedirectOrigins:'https://media.example',
  outbound:async request=>{
   const url=new URL(request.url);
   if(url.origin===credential.origin){
    expect(request.headers.get('authorization')).toBe('Basic '+btoa(credential.username+':'+credential.password));
    expect(request.headers.get('cookie')).toBeNull();
    if(request.method==='PROPFIND'){
     davReads++;
     if(davReads===1)return new Response(null,{status:502});
     expect(request.headers.get('depth')).toBe('1');
     const path=decodeURIComponent(url.pathname.slice(4));
     if(path==='/')return new Response('<multistatus xmlns="DAV:">'+xmlElement(folder,true)+'</multistatus>',{status:207});
     expect(path).toBe(folder);
     return new Response('<multistatus xmlns="DAV:">'+files.map(name=>xmlElement(folder+'/'+name)).join('')+'</multistatus>',{status:207});
    }
    expect(request.method).toBe('GET');
    return Response.redirect(redirect,302);
   }
   expect(url.origin).toBe('https://media.example');
   redirectReads++;
   if(dropNext){dropNext=false;throw new TypeError('interrupted');}
   expect(request.headers.get('authorization')).toBeNull();
   expect(request.headers.get('cookie')).toBeNull();
   const [start,end]=request.headers.get('range')!.slice(6).split('-').map(Number);
   return new Response(rangeMode?rangeData.slice(start,end+1):rangeData,{status:rangeMode?206:200,headers:{
    'content-type':'application/octet-stream','content-range':'bytes '+start+'-'+end+'/256'
   }});
  }
 });
 try{
  const credentials={email:'series-admin@example.test',name:'馆主',password:'Fixture-password-123'};
  const call=(path:string,method='GET',data?:unknown,cookie='',headers:Record<string,string>={})=>
   h.fetch('http://localhost'+path,{method,headers:{cookie,origin:'http://localhost','content-type':'application/json',...headers},
    body:data===undefined?undefined:JSON.stringify(data)});
  await call('/api/admin/bootstrap','POST',credentials,'',{'x-bootstrap-secret':'test-bootstrap-secret'});
  async function login(email:string){
   const response=await call('/api/auth/sign-in/email','POST',{email,password:credentials.password});
   expect(response.status).toBe(200);
   return response.headers.getSetCookie().map(value=>value.split(';')[0]).find(value=>value.startsWith('better-auth.session_token='))!;
  }
  const owner=await login(credentials.email),outside='other-series-user@example.test';
  expect((await call('/api/admin/users','POST',{...credentials,email:outside},owner)).status).toBe(201);
  const guest=await login(outside);
  const api=(url:string,method='GET',data?:unknown)=>call('/api/series'+url,method,data,owner);
  const initialList=await (await api('')).json();
  expect(initialList).toEqual({items:[],canImport:true});
  expect((await call('/api/series')).status).toBe(401);
  expect((await api('/browse','POST',{...credential,origin:'https://elsewhere.example',folder:'/'})).status).toBe(403);
  expect((await api('/browse','POST',{...credential,folder:'/../'})).status).toBe(400);
  const listing=await api('/browse','POST',{...credential,folder:'/'});
  expect(await listing.json()).toMatchObject({folders:[{path:folder}],mediaCount:0});
  const proposed=await api('/preview','POST',{...credential,folder});
  expect(proposed.status,await proposed.clone().text()).toBe(200);
  const raw=await proposed.text(),preview=JSON.parse(raw) as SeriesPreview;
  expect(raw).not.toContain(credential.password);
  expect(preview.groups).toHaveLength(2);
  const pairing=preview.groups.find(group=>group.files.length===3)!;
  expect(pairing.choice).toBeNull();
  const input={previewId:preview.id,title:'现代思维工具100讲',author:'万维钢'};
  expect((await api('/import','POST',input)).status).toBe(422);
  const selected={...input,choices:{[pairing.key]:{pdf:folder+'/'+pdf,audio:folder+'/'+audio}}};
  const imported=await api('/import','POST',selected);
  expect(imported.status,await imported.clone().text()).toBe(200);
  const {id}=await imported.json() as {id:string};
  expect(await (await api('/import','POST',selected)).json()).toEqual({id});
  const saved=await h.db.prepare('SELECT credential FROM series_connections').first<string>('credential');
  expect(saved).not.toContain(credential.password);
  const detail=await (await api('/'+id)).json() as SeriesDetail;
  expect(detail.chapters).toHaveLength(2);
  const chapter=detail.chapters.find(chapter=>chapter.audio)!;
  expect(chapter.title).toBe('发刊词');
  expect((await call('/api/series/'+id,'GET',undefined,guest)).status).toBe(404);
  const media=chapter.pdf!.url,progress='/chapters/'+chapter.id+'/progress';
  expect((await call(media,'GET',undefined,guest)).status).toBe(404);
  const partial=await call(media,'GET',undefined,owner,{range:'bytes=8-15'});
  expect(partial.status,await partial.clone().text()).toBe(206);
  expect(partial.headers.get('content-range')).toBe('bytes 8-15/256');
  expect(partial.headers.get('location')).toBeNull();
  expect([...new Uint8Array(await partial.arrayBuffer())]).toEqual([8,9,10,11,12,13,14,15]);
  expect(redirectReads).toBe(1);
  dropNext=true;
  expect((await call(media,'GET',undefined,owner,{range:'bytes=8-15'})).status).toBe(206);
  expect(redirectReads).toBe(3);
  expect((await call(media,'GET',undefined,owner,{range:'bytes=800-'})).status).toBe(416);
  expect((await call(media,'HEAD',undefined,owner)).headers.get('content-length')).toBe('256');
  redirect='https://unknown.example/file';
  expect(await (await call(media,'GET',undefined,owner)).json()).toMatchObject({error:{code:'SERIES_REDIRECT'}});
  redirect='https://media.example/file';
  rangeMode=false;
  expect(await (await call(media,'GET',undefined,owner)).json()).toMatchObject({error:{code:'SERIES_RANGE_UNAVAILABLE'}});
  rangeMode=true;
  const competing=await Promise.all([
   api(progress,'PUT',{kind:'pdf',position:3,complete:false,revision:0}),
   api(progress,'PUT',{kind:'pdf',position:5,complete:false,revision:0})
  ]);
  expect(competing.map(x=>x.status).sort()).toEqual([200,409]);
  expect((await api(progress,'PUT',{kind:'audio',position:14,complete:true,revision:0})).status).toBe(200);
  files=[audio,bonus];
  const rescan=await (await api('/'+id+'/scan','POST',{})).json() as SeriesPreview;
  expect(rescan.changed).toMatchObject({missing:1});
  expect(await (await api('/import','POST',{...input,previewId:rescan.id})).json()).toEqual({id});
  const updated=await (await api('/'+id)).json() as SeriesDetail;
  expect(updated.chapters.find(x=>x.id===chapter.id)).toMatchObject({
   pdf:{available:false,progress:{revision:1}},
   audio:{available:true,progress:{position:14,revision:1,complete:true}}
  });
  const extraStem='wwg-0318 丨 004 丨 拆分';
  const splitPdf=extraStem+'.pdf',splitCopy=extraStem+' (1).pdf';
  files.push(splitPdf,splitCopy,extraStem+'.mp3');
  const ambiguous=await (await api('/'+id+'/scan','POST',{})).json() as SeriesPreview;
  const splitGroup=ambiguous.groups.find(group=>group.files.some(file=>file.name===splitCopy))!;
  const splitInput={...input,previewId:ambiguous.id,choices:{[splitGroup.key]:{split:true}}};
  expect((await api('/import','POST',splitInput)).status).toBe(200);
  const split=await (await api('/'+id)).json() as SeriesDetail;
  const retained=split.chapters.find(item=>item.title===extraStem+' (1)')!;
  expect((await api('/chapters/'+retained.id+'/progress','PUT',{kind:'pdf',position:4,complete:false,revision:0})).status).toBe(200);
  files=files.filter(file=>file!==splitPdf);
  const afterRemoval=await (await api('/'+id+'/scan','POST',{})).json() as SeriesPreview;
  expect((await api('/import','POST',{...input,previewId:afterRemoval.id})).status).toBe(200);
  const splitRetained=await (await api('/'+id)).json() as SeriesDetail;
  expect(splitRetained.chapters.find(item=>item.id===retained.id)?.pdf).toMatchObject({available:true,progress:{position:4}});
  expect(davReads).toBe(6);
  const summary=async()=>((await (await api('')).json()) as {items:{version:string;hasFiles:number}[]}).items[0];
  const {version}=await summary();
  const remove=(mode:string,v=version)=>api('/'+id,'DELETE',{mode,version:v});
  expect((await call('/api/series/'+id,'DELETE',{mode:'all',version},guest)).status).toBe(409);
  expect((await remove('unknown')).status).toBe(400);
  expect((await remove('files')).status).toBe(200);
  expect((await summary()).hasFiles).toBe(0);
  expect((await remove('all')).status).toBe(409);
  const detached=await (await api('/'+id)).json() as SeriesDetail;
  expect(detached.chapters.find(c=>c.id===retained.id)?.pdf).toMatchObject({available:false,progress:{position:4}});
  const restore=await (await api('/'+id+'/scan','POST',{})).json() as SeriesPreview;
  expect((await api('/import','POST',{...input,previewId:restore.id})).status).toBe(200);
  const restored=await (await api('/'+id)).json() as SeriesDetail;
  expect(restored.chapters.find(c=>c.id===retained.id)?.pdf).toMatchObject({available:true,progress:{position:4}});
  expect((await remove('all',(await summary()).version)).status).toBe(200);
  expect((await api('/'+id)).status).toBe(404);
  expect(await summary()).toBeUndefined();
 }finally{await h.dispose();}
});
