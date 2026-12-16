import {clientId as newClientId} from '../client-id';
import {database,finished,serial,value} from './local-store';
import type {ReaderBookmark,ReaderFile,ReaderLocation} from './types';
import type {AnnotationValue,BookmarkValue,CompleteReaderState,ReaderAccountScope,ReaderCloudRecord,ReaderOperation,ReaderOperationResult,ReaderProgressRecord,ReaderRecord} from './state-types';
export type PendingReaderOperation={seq:number;operation:ReaderOperation;sent:boolean};
export type LocalReaderState={progress:ReaderProgressRecord;annotations:ReaderRecord<AnnotationValue>[];bookmarks:ReaderRecord<BookmarkValue>[];pending:PendingReaderOperation[];drafts:Record<string,string>;draftAnchors:Record<string,AnnotationValue>;conflicts:ReaderOperationResult[];entitySeq:Record<string,number>;stateVersion:number;seq:number;localUpdatedAt:number;imported:boolean};
const stores=['readerStates','readerOutbox','readerDrafts','readerLegacy','files','locations','bookmarks'];
export const readerScopeKey=(scope:ReaderAccountScope)=>JSON.stringify([scope.userId,scope.bookId,scope.hash]);
const entity=(op:ReaderOperation)=>op.kind==='progress'?'progress':op.kind+':'+op.id;
export const emptyReaderState=():LocalReaderState=>({progress:{value:null,revision:0,updatedAt:0,deviceId:null},annotations:[],bookmarks:[],pending:[],drafts:{},draftAnchors:{},conflicts:[],entitySeq:{},stateVersion:0,seq:0,localUpdatedAt:0,imported:false});
async function load(t:IDBTransaction,scope:ReaderAccountScope):Promise<LocalReaderState>{
 const key=readerScopeKey(scope),[core,outbox,drafts]=await Promise.all([value<LocalReaderState>(t.objectStore('readerStates').get(key)),value<PendingReaderOperation[]>(t.objectStore('readerOutbox').get(key)),value<{texts:Record<string,string>;anchors:Record<string,AnnotationValue>}|Record<string,string>>(t.objectStore('readerDrafts').get(key))]);
 if(core){const modern=drafts&&typeof drafts.texts==='object';return {...core,entitySeq:core.entitySeq||{},pending:outbox||[],drafts:modern?drafts.texts as Record<string,string>:(drafts||{}) as Record<string,string>,draftAnchors:modern?drafts.anchors as Record<string,AnnotationValue>:{}};}
 const state=emptyReaderState(),oldKey=JSON.stringify([scope.userId,scope.bookId]);
 const [file,location,bookmarks,archived]=await Promise.all([value<ReaderFile>(t.objectStore('files').get(oldKey)),value<ReaderLocation>(t.objectStore('locations').get(oldKey)),value<ReaderBookmark[]>(t.objectStore('bookmarks').get(oldKey)),value<{location:ReaderLocation|null;bookmarks:ReaderBookmark[]}>(t.objectStore('readerLegacy').get(key))]);
 const previous=archived||(file?.hash===scope.hash?{location,bookmarks:bookmarks||[]}:null);
 if(previous?.location?.hash===scope.hash){state.progress.value={cfi:previous.location.cfi,sectionHref:previous.location.sectionHref,sectionLabel:'',progress:0};state.localUpdatedAt=previous.location.updatedAt;}
 state.bookmarks=(previous?.bookmarks||[]).filter(b=>b.hash===scope.hash).map(b=>({id:b.id,value:{cfi:b.cfi,sectionHref:b.sectionHref,sectionLabel:b.sectionLabel,excerpt:b.excerpt},revision:0,createdAt:b.createdAt,updatedAt:b.updatedAt,deleted:false}));return state;
}
function save(t:IDBTransaction,scope:ReaderAccountScope,state:LocalReaderState){const key=readerScopeKey(scope),{pending,drafts,draftAnchors,...core}=state;t.objectStore('readerStates').put(core,key);t.objectStore('readerOutbox').put(pending,key);t.objectStore('readerDrafts').put({texts:drafts,anchors:draftAnchors},key);}
function update<T>(scope:ReaderAccountScope,work:(state:LocalReaderState)=>T):Promise<T>{return serial(scope.userId,async()=>{const db=await database(),t=db.transaction(stores,'readwrite'),done=finished(t);try{const state=await load(t,scope),result=work(state);save(t,scope,state);await done;return result;}catch(error){try{t.abort();}catch{}await done.catch(()=>{});throw error;}});}
function apply(state:LocalReaderState,op:ReaderOperation,next:ReaderCloudRecord,preserveValue=false){
 if(op.kind==='progress'){const record=next as ReaderProgressRecord;state.progress={...record,value:preserveValue?state.progress.value:record.value};return;}
 const list=op.kind==='annotation'?state.annotations:state.bookmarks,record=next as ReaderRecord<AnnotationValue|BookmarkValue>,at=list.findIndex(item=>item.id===op.id),old=list[at];
 const item={...record,...(preserveValue&&old?{value:old.value,deleted:old.deleted}:{} )};
 if(at<0)list.push(item as never);else list[at]=item as never;
}
export const readerStateStore={
 read(scope:ReaderAccountScope):Promise<LocalReaderState>{return update(scope,s=>structuredClone(s));},
 recoverCheckpoint(scope:ReaderAccountScope,location:ReaderLocation):Promise<void>{return update(scope,s=>{
  if(location.intent!=='user'||location.updatedAt<=s.localUpdatedAt||location.hash!==scope.hash)return;
  const point={cfi:location.cfi,sectionHref:location.sectionHref,sectionLabel:(location.sectionLabel||s.progress.value?.sectionLabel||'').slice(0,512),progress:Number.isFinite(location.progress)?Math.max(0,Math.min(1,location.progress!)):s.progress.value?.progress||0};
  const removed=new Set(s.pending.filter(p=>!p.sent&&p.operation.kind==='progress').map(p=>p.operation.opId));s.pending=s.pending.filter(p=>!removed.has(p.operation.opId));s.conflicts=s.conflicts.filter(c=>!removed.has(c.opId));s.pending.push({seq:++s.seq,sent:false,operation:{kind:'progress',opId:newClientId(),deviceId:newClientId(),baseRevision:s.progress.revision,value:point}});s.entitySeq.progress=s.seq;s.progress.value=point;s.localUpdatedAt=location.updatedAt;
 });},
 stage(scope:ReaderAccountScope,operation:ReaderOperation):Promise<number>{return update(scope,s=>{
  // Sent payloads are immutable: a crash may have hidden a successful response.
  const settled=new Set(s.conflicts.map(c=>c.opId));
  const removed=new Set(s.pending.filter(item=>(!item.sent||settled.has(item.operation.opId))&&entity(item.operation)===entity(operation)).map(item=>item.operation.opId));
  s.pending=s.pending.filter(item=>!removed.has(item.operation.opId));s.conflicts=s.conflicts.filter(item=>!removed.has(item.opId));
  const seq=++s.seq;s.entitySeq[entity(operation)]=seq;s.pending.push({seq,operation:structuredClone(operation),sent:false});s.localUpdatedAt=Date.now();
  if(operation.kind==='progress')s.progress={...s.progress,value:operation.value};
  else{const list=operation.kind==='annotation'?s.annotations:s.bookmarks,old=list.find(item=>item.id===operation.id);apply(s,operation,{id:operation.id,value:operation.value,revision:old?.revision||operation.baseRevision,createdAt:old?.createdAt||Date.now(),updatedAt:Date.now(),deleted:operation.value===null});}
  return seq;
 });},
 claim(scope:ReaderAccountScope,seq:number):Promise<PendingReaderOperation|null>{return update(scope,s=>{const item=s.pending.find(item=>item.seq===seq);if(item)item.sent=true;return item?structuredClone(item):null;});},
 ack(scope:ReaderAccountScope,seq:number,result:ReaderOperationResult):Promise<void>{return update(scope,s=>{
  const pending=s.pending.find(item=>item.seq===seq&&item.operation.opId===result.opId);if(!pending)return;
  if(result.status!=='applied'){s.conflicts=s.conflicts.filter(item=>item.opId!==result.opId);if((s.entitySeq[entity(pending.operation)]||0)>seq){s.pending=s.pending.filter(item=>item.seq!==seq);return;}s.conflicts.push(result);return;}
  s.pending=s.pending.filter(item=>item.seq!==seq);s.conflicts=s.conflicts.filter(item=>item.opId!==result.opId);
  const knownRevision=pending.operation.kind==='progress'?s.progress.revision:(pending.operation.kind==='annotation'?s.annotations:s.bookmarks).find(item=>item.id===(pending.operation as {id:string}).id)?.revision||0;
  if(result.record.revision<knownRevision)return;
  const newer=s.pending.filter(item=>item.seq>seq&&entity(item.operation)===entity(pending.operation));
  apply(s,pending.operation,result.record,(s.entitySeq[entity(pending.operation)]||0)>seq);
  for(const item of newer)if(!item.sent&&item.operation.baseRevision===pending.operation.baseRevision)item.operation.baseRevision=result.record.revision;
 });},
 applyRemote(scope:ReaderAccountScope,page:CompleteReaderState):Promise<void>{return update(scope,s=>{
  const dirty=new Set(s.pending.map(item=>entity(item.operation)));
  if(!dirty.has('progress')&&page.progress.revision>=s.progress.revision){s.progress=page.progress;s.localUpdatedAt=page.progress.updatedAt;}
  // A full GET can have begun before a concurrent push was acknowledged. Tombstones
  // are retained by the server, so absence is never proof to erase an ACKed record.
  for(const kind of ['annotation','bookmark'] as const){const name=kind==='annotation'?'annotations':'bookmarks',records=new Map(s[name].filter(r=>r.revision>0||dirty.has(kind+':'+r.id)).map(r=>[r.id,r]));for(const record of page[name]){const old=records.get(record.id);if(!dirty.has(kind+':'+record.id)&&(!old||record.revision>=old.revision))records.set(record.id,record as never);}s[name]=[...records.values()] as never;}
  s.stateVersion=page.stateVersion;s.imported=true;
 });},
 discard(scope:ReaderAccountScope,opId:string,remote?:ReaderCloudRecord|null):Promise<void>{return update(scope,s=>{const pending=s.pending.find(item=>item.operation.opId===opId);if(!pending)return;s.pending=s.pending.filter(item=>item.operation.opId!==opId);s.conflicts=s.conflicts.filter(item=>item.opId!==opId);if(remote)apply(s,pending.operation,remote);else if(pending.operation.kind!=='progress'){const name=pending.operation.kind==='annotation'?'annotations':'bookmarks',id=pending.operation.id;s[name]=s[name].filter(item=>item.id!==id) as never;}});},
 saveDraft(scope:ReaderAccountScope,id:string,text:string,anchor?:AnnotationValue):Promise<void>{return update(scope,s=>{if(anchor||text){s.drafts[id]=text;if(anchor)s.draftAnchors[id]={...anchor,note:text};}else{delete s.drafts[id];delete s.draftAnchors[id];}});},
 markImported(scope:ReaderAccountScope):Promise<void>{return update(scope,s=>{s.imported=true;});},
 async exportPending(scope:ReaderAccountScope){return new Blob([JSON.stringify(await this.read(scope),null,2)],{type:'application/json'});},
 async clearAccount(userId:string){const {readerStore}=await import('./local-store');await readerStore.clearUser(userId);}
};
