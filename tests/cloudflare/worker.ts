import {ReadingCoordinator as ProductionReadingCoordinator} from '../../src/server/cloudflare/coordinator';
export {AuthRuntime} from '../../src/server/cloudflare/auth-runtime';
import type {Env} from '../../src/server/cloudflare/env';
import {authRuntime,coordinator} from '../../src/server/cloudflare/auth';
import {body} from '../../src/server/cloudflare/security';
import {json,errorResponse} from '../../src/server/cloudflare/errors';
import type {ApiRequest} from '../../src/server/cloudflare/protocol';
import {route} from '../../src/server/cloudflare/router';
import {drainReaderFiles} from '../../src/server/cloudflare/reader-files';
import {processOrganizerJobs} from '../../src/server/cloudflare/library/book-organizer-jobs';
import {runFeishuDaily} from '../../src/server/cloudflare/library/rss-feishu';
export class ReadingCoordinator extends ProductionReadingCoordinator {
 async ageCachedFeed(fetchedAt:string){
  this.ctx.storage.sql.exec("UPDATE rss_archive_feed SET metadata=json_set(metadata,'$.fetchedAt',?) WHERE id=1",fetchedAt);
 }
 async seedLegacyFeed(url:string,fetchedAt:string){
  await this.ctx.storage.put({
   'rss-feed:metadata':{url,title:'Legacy feed',description:'',siteUrl:null,fetchedAt,chunks:1},
   'rss-feed:items:0':[{id:'legacy',title:'Legacy article',url:url+'/old',publishedAt:fetchedAt,summary:'Legacy summary'}]
  });
  await this.alarm();
 }
}
export default {async fetch(request:Request,env:Env){
 const path=new URL(request.url).pathname;
 try{
  // Only this test worker exposes reservation controls; the production dispatcher does not.
  if(path==='/__test/organizer-cron')return json(await processOrganizerJobs(env));
  if(path==='/__test/rss-cache-age'||path==='/__test/rss-legacy'){
   const {url,fetchedAt}=await body<{url:string;fetchedAt:string}>(request);
   const coordinator=env.READING_COORDINATOR.getByName('rss-feed:'+url) as unknown as ReadingCoordinator;
   if(path==='/__test/rss-legacy')await coordinator.seedLegacyFeed(url,fetchedAt);
   else await coordinator.ageCachedFeed(fetchedAt);
   return json(true);
  }
  if(path==='/__test/feishu-cron'){await runFeishuDaily(env);return json(true);}
  if(path==='/__test/reader-drain-race'){
   const a=await body<{id:string;key:string}>(request),bucket=env.READER_FILES!;
   await drainReaderFiles({...env,READER_FILES:{delete:async(key:string)=>{await bucket.delete(key);await bucket.put(key,'late');await coordinator(env).readerFileFailure(a.id,a.key,4);}} as R2Bucket});return json(true);
  }
  if(path==='/__test/reader-drain'){await drainReaderFiles(env);return json(true);}
  if(path==='/__test/reserve')return json(await coordinator(env).reserveAccountChange(new Request(request.url,{headers:request.headers})));
  if(path==='/__test/verify'){const a=await body<{userId:string;nonce:string}>(request);return json(await coordinator(env).verifyAccountChange(a.userId,a.nonce));}
  if(path==='/__test/finish'){const a=await body<{userId:string;nonce:string}>(request);await coordinator(env).finishAccountChange(a.userId,a.nonce);return json(true);}
  return await route(request,env);
 }catch(e){return errorResponse(e);}
}};
