import {reserveJev,runJev,finishJev} from './library/jev';
import {libraryMutate} from './library/service';
import {feedUrl,fetchFeed} from './library/rss';
import type {RssFeed} from '../../lib/library/rss';
import {summarizeDigestFeed} from './library/rss-feishu-card';
import {DurableObject} from 'cloudflare:workers';
import type {Env} from './env';
import {SerialQueue} from './queue';
import {authRuntime} from './auth';
import {one,statement} from './db';
import {registered,mutateReaderFile,readerCleanupStatements} from './reader-file-state';
import {fail,errorResponse,json} from './errors';
import {assertOrigin,body} from './security';
import {validateRpc} from './rpc-contracts';
import type {ApiRequest,RoomEvent} from './protocol';
import {executeReading} from './reading';
import {RoomSockets} from './room-sockets';
import {executeBooks} from './books';
import {executeShelf} from './shelf';
import {write} from './reading';
import {rateStatement} from './rate-limits';
import {handleWereadRequest,handleWereadSyncRequest} from './weread';
import {reserveChange,releaseChange,revokeVisits} from './account-control';
import {requireAdmin} from './auth-guard';
import {deletePublicBook,deleteUserAccount} from './admin-delete';
import {mutateReaderState} from './reader-state-store';
import type {ReaderScope,ReaderOperation} from '../../lib/reader/state-types';
const RSS_CACHE_TTL=10*60_000;
const rssFeedKey='rss-feed:metadata';
const rssChunkKey=(index:number)=>'rss-feed:items:'+index;
type CachedRssFeed=Omit<RssFeed,'items'>&{chunks:number};
export class ReadingCoordinator extends DurableObject<Env>{
 readonly queue=new SerialQueue();
 private sockets=new RoomSockets(this.ctx,this.env);
 private previewInFlight=0;
 private rssRefresh:Promise<RssFeed>|null=null;
 async rssPreview(request:Request,url:string){
  assertOrigin(request,this.env);
  registered(await authRuntime(this.env).resolveActor(request));
  const feed=await this.cachedRssFeed(url);
  registered(await authRuntime(this.env).resolveActor(request));
  return feed;
 }
 async rssDigestFeed(url:string,end:number){
  const feed=await this.refreshRssFeed(feedUrl(url));
  return summarizeDigestFeed(feed.items,end);
 }
 private async cachedRssFeed(url:string){
  if(this.rssRefresh)return this.rssRefresh;
  const entries=await this.ctx.storage.list<CachedRssFeed|RssFeed['items']>({prefix:'rss-feed:'});
  const cached=entries.get(rssFeedKey) as CachedRssFeed|undefined;
  if(cached?.url===url&&Date.now()-Date.parse(cached.fetchedAt)<RSS_CACHE_TTL){
   const {chunks,...metadata}=cached;
   const items=Array.from({length:chunks},(_,index)=>entries.get(rssChunkKey(index)) as RssFeed['items']).flat();
   return {...metadata,items};
  }
  return this.refreshRssFeed(url);
 }
 private refreshRssFeed(url:string){
  if(this.rssRefresh)return this.rssRefresh;
  this.rssRefresh=(async()=>{
   const {items,...metadata}=await fetchFeed(url);
   // Keep each stored value below the Durable Object value limit, even for feeds with full articles.
   const entries:Record<string,CachedRssFeed|RssFeed['items']>={};
   const chunkSize=8;
   const chunks=Math.ceil(items.length/chunkSize);
   for(let index=0;index<chunks;index++)entries[rssChunkKey(index)]=items.slice(index*chunkSize,(index+1)*chunkSize);
   entries[rssFeedKey]={...metadata,chunks};
   await this.ctx.storage.put(entries);
   await this.ctx.storage.setAlarm(Date.now()+RSS_CACHE_TTL);
   return {...metadata,items};
  })().finally(()=>{this.rssRefresh=null;});
  return this.rssRefresh;
 }
 async alarm(){
  await this.ctx.blockConcurrencyWhile(async()=>{
   const cached=await this.ctx.storage.get<CachedRssFeed>(rssFeedKey);
   if(!cached)return;
   const expires=Date.parse(cached.fetchedAt)+RSS_CACHE_TTL;
   if(expires>Date.now()){await this.ctx.storage.setAlarm(expires);return;}
   const entries=await this.ctx.storage.list({prefix:'rss-feed:'});
   await this.ctx.storage.delete([...entries.keys()]);
  });
 }
 async fetch(request:Request):Promise<Response>{try{
  const path=new URL(request.url).pathname;
  if(path==='/api/rpc'){
   if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,this.env);
   const value=await body<unknown>(request,500000);
   const method=(value as {method?:unknown}|null)?.method;
   if(!['preview_shelf_import','import_shelf_batch'].includes(String(method))&&new TextEncoder().encode(JSON.stringify(value)).length>65536)fail('PAYLOAD_TOO_LARGE',413);
   const input=validateRpc(value);
   return json({data:await this.execute(new Request(request.url,{headers:request.headers}),input)});
  }
  if(/^\/api\/bookshelf\/weread\/sync\/(preview|commit)$/.test(path)){
   if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
   if(this.previewInFlight>=2)fail('BUSY',503,true);this.previewInFlight++;
   try{return await handleWereadSyncRequest(request,this.env,actor=>this.queue.enqueue(async()=>{await write(this.env.DB,[await rateStatement(this.env.DB,`weread-sync:${actor.userId}`,60,Date.now())]);}),work=>this.queue.enqueue(work));}
   finally{this.previewInFlight--;}
  }
  if(path==='/api/bookshelf/weread/preview'){
   if(this.previewInFlight>=2)fail('BUSY',503,true);this.previewInFlight++;
   try{return await handleWereadRequest(request,this.env,actor=>this.queue.enqueue(async()=>{await write(this.env.DB,[await rateStatement(this.env.DB,`weread:${actor.userId}`,3,Date.now())]);}));}
   finally{this.previewInFlight--;}
  }
  const match=/^\/api\/ws\/rooms\/([^/]+)$/.exec(path);if(!match)fail('NOT_FOUND',404);return await this.acceptRoomSocket(request,match[1]);
 }catch(e){return errorResponse(e);}}
 async execute(request:Request,input:ApiRequest):Promise<unknown>{return this.queue.enqueue(async()=>{
  for(let attempt=0;attempt<3;attempt++){
   const actor=await authRuntime(this.env).resolveActor(request);if(!actor)fail('UNAUTHENTICATED',401);
   const events:RoomEvent[]=[];
   try{
    const books=new Set(['catalog_books','catalog_books_page','add_book','get_book','my_book_shelf','my_reading_history','save_reading_note','delete_reading_note','delete_reading_record','my_reading_one_lines','my_reading_history_page','my_reading_one_lines_page','discussion_list','publish_summary','edit_summary','delete_summary']);
    const shelf=new Set(['get_personal_shelf_entry','my_removed_shelf','my_personal_shelf','add_shelf_entry','update_shelf_entry','hide_shelf_entry','delete_shelf_entries','restore_shelf_entry','register_private_shelf_book','prepare_private_epub','register_shelf_book','shelf_reading_context','preview_shelf_import','import_shelf_batch','my_weread_sync_targets']);
    const result=shelf.has(input.method)?await executeShelf(this.env.DB,actor,input,Date.now()):books.has(input.method)?await executeBooks(this.env.DB,actor,input,Date.now()):await executeReading(this.env.DB,actor,input,Date.now(),e=>events.push(...e));
    await this.emitAuthorized(events);return result;
   }catch(error){if(error instanceof Error&&error.message==='VERSION_CONFLICT'&&attempt<2)continue;throw error;}
  }
  fail('BUSY',503,true);
 });}
 async libraryAction(request:Request,action:string,id:string,input:unknown):Promise<unknown>{assertOrigin(request,this.env);return this.queue.enqueue(async()=>{for(let attempt=0;attempt<3;attempt++){const actor=registered(await authRuntime(this.env).resolveActor(request));try{return await libraryMutate(this.env.DB,actor,action,id,input,Date.now(),true,this.env);}catch(error){if(error instanceof Error&&error.message==='VERSION_CONFLICT'&&attempt<2)continue;throw error;}}fail('BUSY',503,true);});}
 async jevRecommend(request:Request,slug:string|null,input:unknown):Promise<unknown>{assertOrigin(request,this.env);const reserved=await this.queue.enqueue(async()=>{const actor=slug?null:registered(await authRuntime(this.env).resolveActor(request));return reserveJev(this.env,actor,slug,input,Date.now());});const result=await runJev(this.env,reserved);return this.queue.enqueue(async()=>{if(!slug)registered(await authRuntime(this.env).resolveActor(request));return finishJev(this.env,reserved,result);});}
 async readerFileAction(request:Request,action:string,args:Record<string,unknown>):Promise<unknown>{return this.queue.enqueue(async()=>{for(let attempt=0;attempt<3;attempt++){const actor=registered(await authRuntime(this.env).resolveActor(request));try{return await mutateReaderFile(this.env.DB,actor,action,args,Date.now());}catch(error){if(error instanceof Error&&error.message==='VERSION_CONFLICT'&&attempt<2)continue;throw error;}}throw new Error('BUSY');});}
 async readerStateAction(request:Request,scope:ReaderScope,operations:ReaderOperation[]){return this.queue.enqueue(async()=>{for(let attempt=0;attempt<3;attempt++){const actor=registered(await authRuntime(this.env).resolveActor(request));try{return await mutateReaderState(this.env.DB,actor,scope,operations,Date.now());}catch(error){if(error instanceof Error&&error.message==='VERSION_CONFLICT'&&attempt<2)continue;throw error;}}fail('BUSY',503,true);});}
 async readerFileFailure(id:string,key:string,bytes:number){await this.queue.enqueue(async()=>{await write(this.env.DB,[statement('INSERT INTO reader_file_cleanup(object_key,bytes,created_at) VALUES(?,?,?) ON CONFLICT(object_key) DO UPDATE SET generation=reader_file_cleanup.generation+1,available_at=0,created_at=excluded.created_at',key,bytes,Date.now()),statement('DELETE FROM reader_uploads WHERE id=? AND object_key=?',id,key)]);});}
 async readerFileSweep(){await this.queue.enqueue(()=>write(this.env.DB,readerCleanupStatements("status<>'ready' AND expires_at<=?",[Date.now()],Date.now())));}
 async emitAuthorized(events:RoomEvent[]):Promise<void>{try{await this.sockets.emit(events);}catch{/* A failed hint cannot roll back an already committed ledger. */}}
 async acceptRoomSocket(request:Request,roomId:string){return this.sockets.accept(request,roomId);}
 async closeSessions(ids:string[]){this.sockets.closeSessions(ids);}
 async webSocketMessage(socket:WebSocket,message:string|ArrayBuffer){await this.sockets.message(socket,message);}
 webSocketClose(socket:WebSocket,code:number,reason:string){socket.close(code,reason);}
 webSocketError(socket:WebSocket){socket.close(1011,'Reconnect');}
 async reserveAccountChange(request:Request){return this.queue.enqueue(async()=>{
  const actor=await authRuntime(this.env).resolveActor(request);if(!actor)return null;
  return reserveChange(this.env.DB,actor,Date.now());
 });}
 async verifyAccountChange(userId:string,nonce:string){return !!await one(this.env.DB,'SELECT user_id FROM account_change_locks WHERE user_id=? AND nonce=? AND expires_at>?',[userId,nonce,Date.now()]);}
 async finishAccountChange(userId:string,nonce:string){await this.queue.enqueue(()=>releaseChange(this.env.DB,userId,nonce));}
 async revokeUser(userId:string){await this.queue.enqueue(()=>revokeVisits(this.env.DB,userId,Date.now()));}
 async adminDelete(request:Request,kind:'books'|'users',id:string,confirmation:unknown){return this.queue.enqueue(async()=>{
  for(let attempt=0;attempt<3;attempt++){
   const actor=requireAdmin(await authRuntime(this.env).resolveActor(request));
   try{
    if(kind==='books')return await deletePublicBook(this.env.DB,actor,id,confirmation,Date.now());
    const now=Date.now(),{sessions,rooms}=await deleteUserAccount(this.env.DB,actor,id,confirmation,now);this.sockets.closeSessions(sessions);
    await this.emitAuthorized(rooms.map(roomId=>({roomId,event:'snapshot_changed',serverNow:new Date(now).toISOString()})));return {ok:true};
   }catch(error){if(error instanceof Error&&error.message==='VERSION_CONFLICT'&&attempt<2)continue;throw error;}
  }
  fail('BUSY',503,true);
 });}
}
