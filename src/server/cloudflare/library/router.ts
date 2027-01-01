import {notesFor,targets,fetchNotes} from './notes';
import {wereadEnabled} from '../../../lib/weread/config';
import {jevSettings} from './jev/jev';
import {routeWereadAnnual} from './weread-annual';
import {routeRss,routeRssCacheClear,rssFeedCoordinator} from './rss/rss';
import {routeFeishu} from './rss/rss-feishu';
import {OPML_FILE_LIMIT,planRssImport,rssGroups} from './rss/rss-opml';
import {record} from './validation';
import {previewRssDelete} from './rss/rss-delete';
import {generateBookProposal,organizerSettings,testOrganizer} from './organizer/book-organizer';
import {fieldLocks} from './organizer/book-organizer-write';
import {organizerActivity,organizerBooks,organizerReceipt,previewOrganizerBatch} from './organizer/book-organizer-jobs';
import {rssMarks,rssSaved,rssSavedArticle,rssSettings} from './rss/rss-state';
import type {Env} from '../env';
import {authRuntime,coordinator} from '../auth/auth';
import {registered} from '../reader/reader-file-state';
import {json,fail} from '../errors';
import {body,assertOrigin} from '../security';
import {libraryRead} from './service';
import {publicLibrary,publicCover,publicCoverStates} from './publications';
export async function routeLibrary(request:Request,env:Env):Promise<Response>{const u=new URL(request.url),path=u.pathname;
 if(path.startsWith('/api/public/library/')){const recommendation=/^\/api\/public\/library\/([a-f0-9-]{36})\/recommend$/.exec(path);if(recommendation){if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);return json(await coordinator(env).jevRecommend(new Request(request.url,{headers:request.headers}),recommendation[1],await body(request)));}if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);const states=/^\/api\/public\/library\/([a-f0-9-]{36})\/cover-states$/.exec(path);
 if(states){
  const indexes=new URL(request.url).searchParams.getAll('id');
  if(!indexes.length||indexes.length>40||indexes.some(i=>!/^\d{1,8}$/.test(i)))fail('INVALID_INPUT');
  return json(await publicCoverStates(env.DB,states[1],indexes));
 }
 const cover=/^\/api\/public\/library\/([a-f0-9-]{36})\/covers\/(\d+)$/.exec(path);if(cover)return publicCover(env,cover[1],Number(cover[2]),request);const m=/^\/api\/public\/library\/([a-f0-9-]{36})$/.exec(path);if(!m)fail('NOT_FOUND',404);return json(await publicLibrary(env.DB,m[1]));}
 if(path==='/api/library/weread/annual')return routeWereadAnnual(request,env);
 const actor=registered(await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers})));
 if(request.method!=='GET')assertOrigin(request,env);
 if(path==='/api/library/notes'){
  const owner=actor.userId,entry=new URL(request.url).searchParams.get('entry');
  if(request.method==='GET')return json(entry?await notesFor(env.DB,owner,entry):await targets(env.DB,owner));
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
  const v=record(await body(request,1800000));
  const session=new Request(request.url,{headers:request.headers});
  const book=(await targets(env.DB,owner)).find(b=>b.id===entry);
  if(v.mode==='notebooks'||v.mode==='popular'||v.mode==='sync'){
   if(!wereadEnabled(env))fail('DISABLED',503);
   if(typeof v.apiKey!=='string'||!/^wrk-\S{1,1000}$/.test(v.apiKey))fail('INVALID_INPUT');
   if(!book?.bookId&&v.mode!=='notebooks')fail('NOT_FOUND',404);
   await coordinator(env).libraryAction(session,'notes.reserve','',{});
   try{
    const result=await fetchNotes(v.apiKey,book?.bookId||'',v.mode,request.signal);
    if(v.mode==='notebooks')return json(result);
    v.payload=result;v.bookId=book?.bookId;
   }catch(e){
    const code=e instanceof Error?e.message:'';
    fail(code==='KEY_REJECTED'||code==='UPSTREAM_RATE_LIMITED'?code:'UPSTREAM_INVALID',code==='UPSTREAM_RATE_LIMITED'?429:502);
   }
  }
  if(!book)fail('NOT_FOUND',404);
  return json(await coordinator(env).libraryAction(session,'notes.save',book.id,{payload:v.payload,bookId:v.bookId,edit:v.edit,revision:v.revision}));
 }
 if(path==='/api/library/rss/feishu'||path==='/api/library/rss/feishu/test')return routeFeishu(request,env,actor);
 if(path==='/api/library/rss/cache/clear')return routeRssCacheClear(request,env,actor.userId);
 if(path==='/api/library/rss')return routeRss(request,env,actor.userId);
 if(path==='/api/library/rss/opml/preview'||path==='/api/library/rss/opml'){
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
  const input=await body(request,OPML_FILE_LIMIT*2+4096);
  if(path.endsWith('/preview'))return json((await planRssImport(env.DB,actor.userId,record(input))).preview);
  return json(await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'rss.import','',input));
 }
 if(path==='/api/library/rss/groups'&&request.method==='GET')return json(await rssGroups(env.DB,actor.userId));
 if(path==='/api/library/rss/delete/preview'||path==='/api/library/rss/delete'){
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
  const input=record(await body(request,120000));
  if(path.endsWith('/preview'))return json(await previewRssDelete(env.DB,actor.userId,input));
  return json(await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'rss.delete','',input));
 }
 if(path==='/api/library/rss/settings'){
  if(request.method==='GET')return json(await rssSettings(env.DB,actor.userId));
  if(request.method==='PATCH')return json(await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'rss.settings','',await body(request,4096)));
  fail('METHOD_NOT_ALLOWED',405);
 }
 if(path==='/api/library/rss/saved'&&request.method==='GET'){
  const mode=u.searchParams.get('mode');if(mode!=='starred'&&mode!=='recent')fail('INVALID_INPUT');
  return json(await rssSaved(env.DB,actor,mode,Number(u.searchParams.get('page')||1),u.searchParams.get('q')||''));
 }
 const rssSource=/^\/api\/library\/rss\/sources\/([a-f0-9-]{36})$/.exec(path);
 if(rssSource){
  const id=rssSource[1];
  if(request.method==='GET')return json(await rssSavedArticle(env.DB,actor,id,u.searchParams.get('article')||'',
   async (url,articleId)=>{
    const feed=rssFeedCoordinator(env,url);
    const personal=(env as Env & {personalArticle?:(owner:string,source:string,url:string,guid:string)=>ReturnType<typeof feed.rssStoredArticle>}).personalArticle;
    if(!personal)return feed.rssStoredArticle(articleId);
    const own=await personal(actor.userId,id,url,articleId);
    const shared=await feed.rssStoredArticle(articleId);
    if(!own?.content)return shared??own;
    if(!shared?.content)return own;
    const a=own.content,b=shared.content;
    return !!a.truncated!==!!b.truncated&&Math.min(a.value.length,b.value.length)>1200?
     (a.truncated?shared:own):(a.value.length>=b.value.length?own:shared);
   },!!(env as Env & {personalArticle?:unknown}).personalArticle));
  if(request.method==='POST')return json(await rssMarks(env.DB,actor,id,await body(request,256000)));
  if(request.method==='PATCH')return json(await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'rss.mark',id,await body(request,275000)));
  fail('METHOD_NOT_ALLOWED',405);
 }
 if(path.startsWith('/api/library/organizer/')){
  const action=path.slice('/api/library/organizer/'.length);
  const method=request.method;
  if(action==='settings'&&method==='GET')return json(await organizerSettings(env,actor));
  const session=new Request(request.url,{headers:request.headers});
  if(action==='settings'&&method==='PATCH')return json(await coordinator(env).libraryAction(session,'organizer.settings','',await body(request,100000)));
  if(action==='activity'&&method==='GET')return json(await organizerActivity(env.DB,actor.userId));
  if(action==='books'&&method==='GET')return json(await organizerBooks(env.DB,actor.userId,u.searchParams.get('q')||'',Number(u.searchParams.get('page')||1)));
  if(action==='receipt'&&method==='GET')return json(await organizerReceipt(env.DB,actor.userId,u.searchParams.get('id')||''));
  if(action==='locks'&&method==='GET')return json({locked:await fieldLocks(env.DB,actor.userId,u.searchParams.get('entryId')||'')});
  if(action==='batch-preview'&&method==='POST')return json(await previewOrganizerBatch(env.DB,actor.userId,record(await body(request,8000))));
  if(['apply','queue','undo','withdraw','locks','pilot'].includes(action)&&method==='POST')
   return json(await coordinator(env).libraryAction(session,'organizer.'+action,'',await body(request,95000)));
  if((action==='test'||action==='generate')&&method==='POST'){
   const input=record(await body(request,18000));
   await coordinator(env).libraryAction(session,'organizer.reserve','',{});
   if(action==='test')return json(await testOrganizer(env,actor.userId));
   return json(await generateBookProposal(env,actor.userId,input));
  }
  fail('METHOD_NOT_ALLOWED',405);
 }
 if(path==='/api/library/capabilities'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);const s=await jevSettings(env,actor.userId);return json({semanticSearch:{enabled:s.configured&&s.enabled,mode:s.configured&&s.enabled?'live':'unconfigured'}});}
 if(path==='/api/library/search'){if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);return json(await coordinator(env).jevRecommend(new Request(request.url,{headers:request.headers}),null,await body(request)));}
 if(path==='/api/library/jev'){if(request.method==='GET')return json(await jevSettings(env,actor.userId));if(!['PATCH','DELETE'].includes(request.method))fail('METHOD_NOT_ALLOWED',405);return json(await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),request.method==='DELETE'?'jev.delete':'jev.update','',await body(request)));}
 const match=/^\/api\/library\/entries\/([^/]+)\/details$/.exec(path),cm=/^\/api\/library\/content\/([^/]+)$/.exec(path);
 let action='',id='';const method=request.method;
 if(match){action='details';id=decodeURIComponent(match[1]);if(!['GET','PATCH'].includes(method))fail('METHOD_NOT_ALLOWED',405);}
 else if(path==='/api/library/category-refill'&&method==='POST')action='category.refill';
 else if(cm){id=decodeURIComponent(cm[1]);action=method==='PATCH'?'content.update':method==='DELETE'?'content.delete':'';}
 else if(path==='/api/library/overview'&&method==='GET')action='overview';
 else if(path==='/api/library/reading/annual'&&method==='GET')action='reading.annual';
 else if(path==='/api/library/export'&&method==='GET')action='export';
 else if(path==='/api/library/profile'&&['GET','PATCH'].includes(method))action='profile';
 else if(path==='/api/library/content'&&['GET','POST'].includes(method))action=method==='GET'?'content':'content.create';
 else if(path==='/api/library/publications/preview'&&method==='POST')return json(await libraryRead(env.DB,actor,'publication.preview',await body(request)));
 else if(path==='/api/library/publications/exhibitions'&&method==='PATCH')return json(await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'publication.exhibitions','',await body(request,300000)));
 else if(path==='/api/library/publications')action=method==='GET'?'publication':method==='POST'?'publication.publish':method==='DELETE'?'publication.revoke':method==='PATCH'?'publication.toggle':'';
 if(!action)fail('NOT_FOUND',404);
 const args:Record<string,unknown>=Object.fromEntries(u.searchParams);if(id)args.id=id;
 if(action==='reading.annual')args.year=Number(args.year);
 const data=method==='GET'?await libraryRead(env.DB,actor,action,args):await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),action,id,await body(request));
 const response=json(data);response.headers.set('cache-control','private, no-store');return response;
}
