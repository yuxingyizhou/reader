import {clientId as newClientId} from '../client-id';
import {ApiError,identityVersion,subscribeIdentityInvalidation} from '../auth-client';
import {readerStateStore,emptyReaderState,type LocalReaderState} from './state-store';
import {readerSyncApi,readerSyncBody} from './sync-api';
import {readerStateLimits} from './state-types';
import type {AnnotationValue,BookmarkValue,CompleteReaderState,ReaderAccountScope,ReaderOperation,ReaderPoint,ReaderProgressRecord,ReaderSyncStatus} from './state-types';
export type ReaderSyncSnapshot={state:LocalReaderState;status:ReaderSyncStatus;resume:ReaderPoint|null};
type Clock={now:()=>number;timer:(callback:()=>void,ms:number)=>unknown;clear:(handle:unknown)=>void;random:()=>number};
type Identity={currentEpoch:()=>number;subscribe:(callback:()=>void)=>()=>void};
type Options={scope:ReaderAccountScope;registered:boolean;initiallyExposed?:boolean;initialPoint?:ReaderPoint|null;store?:typeof readerStateStore;api?:typeof readerSyncApi;clock?:Clock;identity?:Identity;onChange:(snapshot:ReaderSyncSnapshot)=>void};
export type ReaderSyncController=ReturnType<typeof createReaderSyncController>;
const same=(a:ReaderPoint|null,b:ReaderPoint|null)=>a?.cfi===b?.cfi&&a?.sectionHref===b?.sectionHref;
function device(){try{const key='reader-device-id',saved=localStorage.getItem(key);if(saved&&/^[a-f0-9-]{36}$/.test(saved))return saved;const id=newClientId();localStorage.setItem(key,id);return id;}catch{return newClientId();}}
export function createReaderSyncController(options:Options){
 const {scope,registered}=options,store=options.store||readerStateStore,api=options.api||readerSyncApi,clock=options.clock||{now:()=>Date.now(),timer:(cb,ms)=>setTimeout(cb,ms),clear:h=>clearTimeout(h as ReturnType<typeof setTimeout>),random:()=>Math.random()},identity=options.identity||{currentEpoch:identityVersion,subscribe:subscribeIdentityInvalidation};
 const epoch=identity.currentEpoch(),abort=new AbortController(),deviceId=device();let closed=false,exposed=!!options.initiallyExposed,touched=false,visible=typeof document==='undefined'||!document.hidden,terminal=false,attempt=0,lastPositionWrite=-Infinity;
 let state=emptyReaderState(),resume:ReaderPoint|null=null,currentPoint:ReaderPoint|null=options.initialPoint||null,remoteProgress:ReaderProgressRecord|null=null,networkError=false,fetched=false;
 let pushTimer:unknown,pollTimer:unknown,retryTimer:unknown,openTimer:unknown,pushFlight:Promise<void>|null=null,pullFlight:Promise<void>|null=null;
 const alive=()=>!closed&&identity.currentEpoch()===epoch;
 const clear=(handle:unknown)=>{if(handle!==undefined)clock.clear(handle);};
 const base=()=>({opId:newClientId(),deviceId,baseRevision:0});
 const blocked=()=>new Set(state.conflicts.map(c=>c.opId));
 async function emit(){if(!alive())return;const next=await store.read(scope);if(!alive())return;state=next;options.onChange({state:next,status:!registered?'local':next.conflicts.length||resume?'conflict':networkError?'offline':!fetched||next.pending.length?'pending':'saved',resume});}
 function failed(error:unknown){if(!alive())return;networkError=true;if(error instanceof ApiError&&['UNAUTHENTICATED','LOGIN_REQUIRED','FORBIDDEN','BOOK_NOT_FOUND','NOT_FOUND'].includes(error.code))terminal=true;
  if(!terminal&&retryTimer===undefined){const delay=[2000,5000,15000,30000,60000][Math.min(attempt++,4)]*(.9+clock.random()*.2);retryTimer=clock.timer(()=>{retryTimer=undefined;if(visible)void retry(false);},delay);}void emit().catch(()=>{});
 }
 function recovered(){networkError=false;attempt=0;clear(retryTimer);retryTimer=undefined;}
 function schedulePush(){if(!alive()||!registered||terminal||retryTimer!==undefined)return;clear(pushTimer);pushTimer=clock.timer(()=>{pushTimer=undefined;void push(false);},0);}
 async function pull(){
  if(!alive()||!registered||terminal)return;if(pullFlight)return pullFlight;
  pullFlight=(async()=>{try{
   let cursor:string|null=null,complete:CompleteReaderState|null=null;
   for(let restarts=0;restarts<3;restarts++){
    try{do{const page=await api.state(scope,cursor,abort.signal,state.imported?state.stateVersion:undefined);if(!alive())return;if(page.unchanged){fetched=true;if(!state.pending.length)recovered();await emit();schedulePush();return;}if(!complete)complete={scope:page.scope,stateVersion:page.stateVersion,progress:page.progress,annotations:[],bookmarks:[]};if(page.stateVersion!==complete.stateVersion)throw new ApiError('READER_STATE_CHANGED',true);complete.annotations.push(...page.annotations);complete.bookmarks.push(...page.bookmarks);cursor=page.nextCursor;}while(cursor);break;}
    catch(error){if(error instanceof ApiError&&error.code==='READER_STATE_CHANGED'&&restarts<2){cursor=null;complete=null;continue;}throw error;}
   }
   if(!complete||!alive())return;state=await store.read(scope);if(!alive())return;remoteProgress=complete.progress;
   const pendingProgress=state.pending.find(p=>p.operation.kind==='progress'),local=state.progress.value||currentPoint;
   const different=!!complete.progress.value&&!same(local,complete.progress.value);
   if(!state.imported){
    if(state.progress.value&&!complete.progress.value&&!pendingProgress)await store.stage(scope,{...base(),kind:'progress',baseRevision:complete.progress.revision,value:state.progress.value});
    for(const item of state.bookmarks){if(item.deleted||!item.value||state.pending.some(p=>p.operation.kind==='bookmark'&&p.operation.id===item.id)||complete.bookmarks.some(r=>!r.deleted&&(r.id===item.id||r.value?.cfi===item.value?.cfi)))continue;await store.stage(scope,{...base(),kind:'bookmark',id:/^[a-f0-9-]{36}$/i.test(item.id)?item.id:newClientId(),value:item.value});}
   }
   const newerProgress=complete.progress.revision>state.progress.revision;
   if(different&&(newerProgress||!state.imported&&state.localUpdatedAt>0)&&(exposed||touched||(!state.imported&&state.localUpdatedAt>0))){
    resume=complete.progress.value;
    if(local&&!pendingProgress){const op:ReaderOperation={...base(),kind:'progress',value:local,baseRevision:state.progress.revision},seq=await store.stage(scope,op);await store.ack(scope,seq,{opId:op.opId,status:'conflict',current:complete.progress});}
   }
   await store.applyRemote(scope,complete);if(!alive())return;fetched=true;await emit();if(!state.pending.length){recovered();await emit();}schedulePush();
  }catch(error){failed(error);}finally{pullFlight=null;}})();return pullFlight;
 }
 function schedulePoll(){clear(pollTimer);pollTimer=undefined;if(alive()&&registered&&visible&&!terminal&&!networkError)pollTimer=clock.timer(()=>{pollTimer=undefined;void pull().finally(schedulePoll);},30000);}
 async function push(force:boolean):Promise<void>{
  if(!alive()||!registered||terminal)return;if(pushFlight){await pushFlight;if(alive()&&force)return push(true);return;}
  pushFlight=(async()=>{try{
   state=await store.read(scope);if(!alive())return;const excluded=blocked(),eligible=state.pending.filter(p=>!excluded.has(p.operation.opId)&&(p.operation.kind!=='progress'||force||clock.now()-lastPositionWrite>=5000)).slice(0,20);
   if(!eligible.length){if(state.pending.some(p=>p.operation.kind==='progress'&&!excluded.has(p.operation.opId))){clear(pushTimer);pushTimer=clock.timer(()=>{pushTimer=undefined;void push(false);},Math.max(1,5000-(clock.now()-lastPositionWrite)));}return;}
   const claimed=[];for(const item of eligible){if(new TextEncoder().encode(readerSyncBody(scope,[...claimed.map(p=>p.operation),item.operation])).length>readerStateLimits.body)break;const next=await store.claim(scope,item.seq);if(!alive())return;if(next)claimed.push(next);}
   if(!claimed.length)return;if(claimed.some(p=>p.operation.kind==='progress'))lastPositionWrite=clock.now();
   const result=await api.sync(scope,claimed.map(p=>p.operation),abort.signal);if(!alive())return;
   for(const item of claimed){const ack=result.results.find(r=>r.opId===item.operation.opId);if(!ack)throw new Error('Incomplete sync response');await store.ack(scope,item.seq,ack);if(!alive())return;if(item.operation.kind==='progress'){if(ack.status==='conflict'&&ack.current&&'deviceId' in ack.current){remoteProgress=ack.current;resume=ack.current.value;}else if(ack.status==='applied'&&'deviceId' in ack.record&&ack.record.revision>=(remoteProgress?.revision||0)){remoteProgress=ack.record;resume=null;}}}
   recovered();await emit();if(pollTimer===undefined)schedulePoll();const pending=state.pending.filter(p=>!blocked().has(p.operation.opId));if(pending.length)schedulePush();
  }catch(error){failed(error);}finally{pushFlight=null;}})();return pushFlight;
 }
 async function retry(manual=true){if(!alive()||!registered)return;if(manual){terminal=false;attempt=0;}clear(retryTimer);retryTimer=undefined;await pull();await push(manual);await emit();schedulePoll();}
 function dispose(){if(closed)return;closed=true;abort.abort();clear(pushTimer);clear(pollTimer);clear(retryTimer);clear(openTimer);unsub();if(typeof window!=='undefined')window.removeEventListener('online',online);}
 const unsub=identity.subscribe(dispose),online=()=>{void retry();};if(typeof window!=='undefined')window.addEventListener('online',online);
 return {
  async open(){state=await store.read(scope);if(!alive())return {local:state,initial:null};await emit();if(registered){const timeout=new Promise<void>(resolve=>{openTimer=clock.timer(resolve,800);});await Promise.race([pull(),timeout]);clear(openTimer);openTimer=undefined;}if(!alive())return {local:state,initial:null};exposed=true;const initial=state.progress.value;currentPoint=initial;schedulePoll();return {local:state,initial};},
  async recordPosition(point:ReaderPoint,cause:'user'|'restore'|'reflow'){
   if(!alive())return;currentPoint=point;if(cause!=='user')return;touched=true;state=await store.read(scope);if(!alive())return;await store.stage(scope,{...base(),kind:'progress',baseRevision:state.progress.revision,value:point});await emit();schedulePush();
  },
  async putAnnotation(id:string,value:AnnotationValue|null){if(!alive())return;state=await store.read(scope);if(!alive())return;await store.stage(scope,{...base(),kind:'annotation',id,value,baseRevision:state.annotations.find(r=>r.id===id)?.revision||0});await emit();schedulePush();},
  async putBookmark(id:string,value:BookmarkValue|null){if(!alive())return;state=await store.read(scope);if(!alive())return;await store.stage(scope,{...base(),kind:'bookmark',id,value,baseRevision:state.bookmarks.find(r=>r.id===id)?.revision||0});await emit();schedulePush();},
  async resolve(opId:string,choice:'local'|'remote'){
   if(!alive())return;state=await store.read(scope);if(!alive())return;
   const conflict=state.conflicts.find(c=>c.opId===opId),pending=state.pending.find(p=>p.operation.opId===opId);
   if(opId==='progress'){
    for(const item of state.pending.filter(p=>p.operation.kind==='progress'))await store.discard(scope,item.operation.opId,choice==='remote'?remoteProgress:undefined);
    if(choice==='local'&&currentPoint&&remoteProgress)await store.stage(scope,{...base(),kind:'progress',value:currentPoint,baseRevision:remoteProgress.revision});else if(choice==='remote')currentPoint=remoteProgress?.value||currentPoint;
   }else if(conflict?.status==='rejected'&&pending){
    await store.discard(scope,opId);if(choice==='local')await store.stage(scope,{...pending.operation,opId:newClientId()});else await pull();
   }else if(conflict?.status==='conflict'&&pending){
    await store.discard(scope,opId,conflict.current);if(choice==='local'){const op={...pending.operation,opId:newClientId(),baseRevision:conflict.current?.revision||0};if(op.kind!=='progress'&&conflict.current&&'deleted' in conflict.current&&conflict.current.deleted){op.id=newClientId();op.baseRevision=0;}await store.stage(scope,op);}
   }
   resume=null;await emit();await push(true);
  },
  setVisible(value:boolean){visible=value;clear(pollTimer);pollTimer=undefined;if(value){void pull().finally(schedulePoll);}else void push(true);},
  retry,refreshLocal:emit,flush:()=>push(true),dispose
 };
}
