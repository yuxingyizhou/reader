import {ReaderError,defaultReaderSettings,type ReaderKey,type ReaderFile,type ReaderLocation,type ReaderSettings,type ReaderBookmark} from './types';

const id=(key:ReaderKey)=>JSON.stringify([key.userId,key.bookId]);
const checkpointPrefix='shijian-reader-position:';
const checkpointKey=(key:ReaderKey)=>checkpointPrefix+id(key);
const boundedString=(value:unknown,max:number,required=false):value is string=>typeof value==='string'&&value.length<=max&&(!required||value.trim().length>0);
function validLocation(value:unknown):value is ReaderLocation {
 if(!value||typeof value!=='object')return false;
 const location=value as ReaderLocation;
 return typeof location.hash==='string'&&/^[a-f0-9]{64}$/.test(location.hash)&&boundedString(location.cfi,8192,true)&&location.cfi.startsWith('epubcfi(')&&location.cfi.endsWith(')')&&boundedString(location.sectionHref,2048)&&Number.isFinite(location.updatedAt)&&location.updatedAt>0;
}
function validBookmark(value:unknown):value is ReaderBookmark {
 if(!validLocation(value))return false;
 const bookmark=value as ReaderBookmark;
 return boundedString(bookmark.id,128,true)&&boundedString(bookmark.sectionLabel,512)&&boundedString(bookmark.excerpt,1000)&&Number.isFinite(bookmark.createdAt)&&bookmark.createdAt>0;
}
function bookmarks(value:unknown,hash:string):ReaderBookmark[]{return Array.isArray(value)?value.filter((item):item is ReaderBookmark=>validBookmark(item)&&item.hash===hash):[];}
function checkpoint(key:ReaderKey):ReaderLocation|null{try{const value:unknown=JSON.parse(localStorage.getItem(checkpointKey(key))||'null');return validLocation(value)?value:null;}catch{return null;}}
function clearCheckpoint(key:ReaderKey,expected?:ReaderLocation){try{const current=checkpoint(key);if(!expected||current?.hash===expected.hash&&current?.updatedAt===expected.updatedAt&&current?.cfi===expected.cfi)localStorage.removeItem(checkpointKey(key));}catch{/* IndexedDB remains available when synchronous storage is disabled. */}}
function ownedBy(key:IDBValidKey|string,userId:string){try{return JSON.parse(String(key))[0]===userId;}catch{return false;}}

let connection:Promise<IDBDatabase>|null=null;
const serials=new Map<string,Promise<unknown>>();
export function database(){
 if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
  let settled=false;
  const fail=()=>{if(!settled){settled=true;reject(new ReaderError('STORAGE_UNAVAILABLE'));}};
  try{
   const request=indexedDB.open('shijian-reader',3);
   request.onupgradeneeded=()=>{for(const name of ['files','locations','settings','bookmarks','readerStates','readerOutbox','readerDrafts','readerLegacy'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);};
   request.onsuccess=()=>{const db=request.result;if(settled){db.close();return;}settled=true;db.onversionchange=()=>{db.close();connection=null;};resolve(db);};
   request.onerror=request.onblocked=fail;
  }catch{fail();}
 }).catch(error=>{connection=null;throw error;});
 return connection;
}
export const value=<T>(request:IDBRequest)=>new Promise<T|null>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result??null);request.onerror=()=>reject(new ReaderError(request.error?.name==='QuotaExceededError'?'STORAGE_FULL':'STORAGE_UNAVAILABLE'));});
export function finished(transaction:IDBTransaction){const promise=new Promise<void>((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onerror=transaction.onabort=()=>reject(new ReaderError(transaction.error?.name==='QuotaExceededError'?'STORAGE_FULL':'STORAGE_UNAVAILABLE'));});void promise.catch(()=>{});return promise;}
// Account serialization also orders clearUser against saves already in flight.
export function serial<T>(userId:string,work:()=>Promise<T>){const next=(serials.get(userId)||Promise.resolve()).catch(()=>{}).then(work);serials.set(userId,next);void next.finally(()=>{if(serials.get(userId)===next)serials.delete(userId);}).catch(()=>{});return next;}
async function get<T>(store:string,key:string){const db=await database();return value<T>(db.transaction(store,'readonly').objectStore(store).get(key));}
export function normalizeReaderSettings(input:Partial<ReaderSettings>):ReaderSettings{const clamp=(value:unknown,fallback:number,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;return {fontSize:clamp(input.fontSize,19,14,30),lineHeight:clamp(input.lineHeight,1.9,1.4,2.4),theme:input.theme==='night'?'night':'paper',animation:input.animation!==false,pageMode:input.pageMode==='single'?'single':'double',...(['auto','single','double'].includes(input.tabletPageMode||'')?{tabletPageMode:input.tabletPageMode}:{}),margin:input.margin==='compact'||input.margin==='wide'?input.margin:'normal',...(typeof input.selectionMode==='boolean'?{selectionMode:input.selectionMode}:{}),...(['serif','sans'].includes(input.font||'')?{font:input.font}:{}),...(typeof input.paragraphSpacing==='number'&&Number.isFinite(input.paragraphSpacing)?{paragraphSpacing:clamp(input.paragraphSpacing,1,.3,2)}:{}),...(typeof input.indent==='boolean'?{indent:input.indent}:{})};}

export const readerStore={
 checkpointLocation(key:ReaderKey,location:ReaderLocation){try{localStorage.setItem(checkpointKey(key),JSON.stringify(location));}catch{/* Keep the asynchronous save path. */}},
 getFile(key:ReaderKey){return get<ReaderFile>('files',id(key));},
 saveFile(key:ReaderKey,file:File):Promise<ReaderFile>{return serial(key.userId,async()=>{
  if(file.size>30*1024*1024)throw new ReaderError('TOO_LARGE');
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');
  const db=await database(),transaction=db.transaction(['files','locations','bookmarks','readerLegacy'],'readwrite'),done=finished(transaction),files=transaction.objectStore('files');
  const old=await value<ReaderFile>(files.get(id(key))),record={...key,hash,name:file.name,size:file.size,blob:file,savedAt:Date.now()};
  if(old&&old.hash!==hash){const [location,items]=await Promise.all([value<ReaderLocation>(transaction.objectStore('locations').get(id(key))),value<ReaderBookmark[]>(transaction.objectStore('bookmarks').get(id(key)))]);transaction.objectStore('readerLegacy').put({location,bookmarks:items||[]},JSON.stringify([key.userId,key.bookId,old.hash]));}
  files.put(record,id(key));
  if(old?.hash!==hash){transaction.objectStore('locations').delete(id(key));transaction.objectStore('bookmarks').delete(id(key));}
  await done;if(old?.hash!==hash)clearCheckpoint(key);return record;
 });},
 removeFile(key:ReaderKey){return serial(key.userId,async()=>{const db=await database(),transaction=db.transaction(['files','locations','bookmarks'],'readwrite'),done=finished(transaction);for(const name of ['files','locations','bookmarks'])transaction.objectStore(name).delete(id(key));await done;clearCheckpoint(key);});},
 async getLocation(key:ReaderKey,hash:string){const [legacy,file]=await Promise.all([get<ReaderLocation>('locations',id(key)),get<ReaderFile>('files',id(key))]);if(file?.hash!==hash)return null;const {readerStateStore}=await import('./state-store'),state=await readerStateStore.read({...key,hash});const recovery=checkpoint(key);if(recovery?.hash===hash&&recovery.intent==='user'&&recovery.updatedAt>state.localUpdatedAt)await readerStateStore.recoverCheckpoint({...key,hash},recovery);const cached=state.progress.value?{hash,cfi:state.progress.value.cfi,sectionHref:state.progress.value.sectionHref,updatedAt:state.localUpdatedAt}:null,location=legacy?.hash===hash&&legacy.updatedAt>(cached?.updatedAt||0)?legacy:cached;if(recovery?.hash===hash&&recovery.updatedAt>=(location?.updatedAt||0))return recovery;return location;},
 saveLocation(key:ReaderKey,location:ReaderLocation){return serial(key.userId,async()=>{const db=await database(),transaction=db.transaction(['files','locations'],'readwrite'),done=finished(transaction);const file=await value<ReaderFile>(transaction.objectStore('files').get(id(key)));if(file?.hash===location.hash)transaction.objectStore('locations').put(location,id(key));await done;clearCheckpoint(key,location);});},
 async getBookmarks(key:ReaderKey,hash:string):Promise<ReaderBookmark[]>{
  if((await get<ReaderFile>('files',id(key)))?.hash!==hash)return [];
  const {readerStateStore}=await import('./state-store'),state=await readerStateStore.read({...key,hash});return state.bookmarks.filter(item=>!item.deleted&&item.value).map(item=>({...item.value!,id:item.id,hash,createdAt:item.createdAt,updatedAt:item.updatedAt})).sort((a,b)=>b.createdAt-a.createdAt);
 },
 async addBookmark(key:ReaderKey,bookmark:ReaderBookmark):Promise<void>{
  if(!validBookmark(bookmark))throw new TypeError('Invalid reader bookmark');
  if((await get<ReaderFile>('files',id(key)))?.hash!==bookmark.hash)return;
  const {readerStateStore}=await import('./state-store'),scope={...key,hash:bookmark.hash},state=await readerStateStore.read(scope);if(state.bookmarks.some(item=>!item.deleted&&(item.id===bookmark.id||item.value?.cfi===bookmark.cfi)))return;
  await readerStateStore.stage(scope,{kind:'bookmark',id:bookmark.id,opId:crypto.randomUUID(),deviceId:crypto.randomUUID(),baseRevision:0,value:{cfi:bookmark.cfi,sectionHref:bookmark.sectionHref,sectionLabel:bookmark.sectionLabel,excerpt:bookmark.excerpt}});
 },
 async removeBookmark(key:ReaderKey,hash:string,bookmarkId:string):Promise<void>{
  if((await get<ReaderFile>('files',id(key)))?.hash!==hash)return;
  const {readerStateStore}=await import('./state-store'),scope={...key,hash},state=await readerStateStore.read(scope),old=state.bookmarks.find(item=>item.id===bookmarkId);if(!old||old.deleted)return;await readerStateStore.stage(scope,{kind:'bookmark',id:bookmarkId,opId:crypto.randomUUID(),deviceId:crypto.randomUUID(),baseRevision:old.revision,value:null});
 },
 async getSettings(userId:string,bookId?:string){const saved=(bookId?await get<ReaderSettings>('settings',id({userId,bookId})):null)||await get<ReaderSettings>('settings',userId);return normalizeReaderSettings(saved||{...defaultReaderSettings,animation:!window.matchMedia('(prefers-reduced-motion: reduce)').matches});},
 saveSettings(userId:string,settings:ReaderSettings,bookId?:string){return serial(userId,async()=>{const db=await database(),transaction=db.transaction('settings','readwrite'),done=finished(transaction);transaction.objectStore('settings').put(normalizeReaderSettings(settings),bookId?id({userId,bookId}):userId);await done;});},
 clearUser(userId:string){return serial(userId,async()=>{
  try{for(const name of Object.keys(localStorage))if(name.startsWith(checkpointPrefix)&&ownedBy(name.slice(checkpointPrefix.length),userId))localStorage.removeItem(name);}catch{}
  const names=['files','locations','bookmarks','readerStates','readerOutbox','readerDrafts','readerLegacy'],db=await database(),transaction=db.transaction([...names,'settings'],'readwrite'),done=finished(transaction);
  for(const name of names){const request=transaction.objectStore(name).openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;if(ownedBy(cursor.key,userId))cursor.delete();cursor.continue();};}
  const settings=transaction.objectStore('settings').openCursor();settings.onsuccess=()=>{const cursor=settings.result;if(!cursor)return;if(cursor.key===userId||ownedBy(cursor.key,userId))cursor.delete();cursor.continue();};await done;
 });}
};

