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
function database(){
 if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
  let settled=false;
  const fail=()=>{if(!settled){settled=true;reject(new ReaderError('STORAGE_UNAVAILABLE'));}};
  try{
   const request=indexedDB.open('shijian-reader',2);
   request.onupgradeneeded=()=>{for(const name of ['files','locations','settings','bookmarks'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);};
   request.onsuccess=()=>{const db=request.result;if(settled){db.close();return;}settled=true;db.onversionchange=()=>{db.close();connection=null;};resolve(db);};
   request.onerror=request.onblocked=fail;
  }catch{fail();}
 }).catch(error=>{connection=null;throw error;});
 return connection;
}
const value=<T>(request:IDBRequest)=>new Promise<T|null>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result??null);request.onerror=()=>reject(new ReaderError(request.error?.name==='QuotaExceededError'?'STORAGE_FULL':'STORAGE_UNAVAILABLE'));});
function finished(transaction:IDBTransaction){const promise=new Promise<void>((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onerror=transaction.onabort=()=>reject(new ReaderError(transaction.error?.name==='QuotaExceededError'?'STORAGE_FULL':'STORAGE_UNAVAILABLE'));});void promise.catch(()=>{});return promise;}
// Account serialization also orders clearUser against saves already in flight.
function serial<T>(userId:string,work:()=>Promise<T>){const next=(serials.get(userId)||Promise.resolve()).catch(()=>{}).then(work);serials.set(userId,next);void next.finally(()=>{if(serials.get(userId)===next)serials.delete(userId);}).catch(()=>{});return next;}
async function get<T>(store:string,key:string){const db=await database();return value<T>(db.transaction(store,'readonly').objectStore(store).get(key));}
export function normalizeReaderSettings(input:Partial<ReaderSettings>):ReaderSettings{const clamp=(value:unknown,fallback:number,min:number,max:number)=>typeof value==='number'&&Number.isFinite(value)?Math.min(max,Math.max(min,value)):fallback;return {fontSize:clamp(input.fontSize,19,14,30),lineHeight:clamp(input.lineHeight,1.9,1.4,2.4),theme:input.theme==='night'?'night':'paper',animation:input.animation!==false,pageMode:input.pageMode==='single'?'single':'double',...(['auto','single','double'].includes(input.tabletPageMode||'')?{tabletPageMode:input.tabletPageMode}:{}),margin:input.margin==='compact'||input.margin==='wide'?input.margin:'normal'};}

export const readerStore={
 checkpointLocation(key:ReaderKey,location:ReaderLocation){try{localStorage.setItem(checkpointKey(key),JSON.stringify(location));}catch{/* Keep the asynchronous save path. */}},
 getFile(key:ReaderKey){return get<ReaderFile>('files',id(key));},
 saveFile(key:ReaderKey,file:File):Promise<ReaderFile>{return serial(key.userId,async()=>{
  if(file.size>30*1024*1024)throw new ReaderError('TOO_LARGE');
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');
  const db=await database(),transaction=db.transaction(['files','locations','bookmarks'],'readwrite'),done=finished(transaction),files=transaction.objectStore('files');
  const old=await value<ReaderFile>(files.get(id(key))),record={...key,hash,name:file.name,size:file.size,blob:file,savedAt:Date.now()};files.put(record,id(key));
  if(old?.hash!==hash){transaction.objectStore('locations').delete(id(key));transaction.objectStore('bookmarks').delete(id(key));}
  await done;if(old?.hash!==hash)clearCheckpoint(key);return record;
 });},
 removeFile(key:ReaderKey){return serial(key.userId,async()=>{const db=await database(),transaction=db.transaction(['files','locations','bookmarks'],'readwrite'),done=finished(transaction);for(const name of ['files','locations','bookmarks'])transaction.objectStore(name).delete(id(key));await done;clearCheckpoint(key);});},
 async getLocation(key:ReaderKey,hash:string){const [location,file]=await Promise.all([get<ReaderLocation>('locations',id(key)),get<ReaderFile>('files',id(key))]);if(file?.hash!==hash)return null;const recovery=checkpoint(key);if(recovery?.hash===hash&&recovery.updatedAt>=(location?.updatedAt||0))return recovery;return location?.hash===hash?location:null;},
 saveLocation(key:ReaderKey,location:ReaderLocation){return serial(key.userId,async()=>{const db=await database(),transaction=db.transaction(['files','locations'],'readwrite'),done=finished(transaction);const file=await value<ReaderFile>(transaction.objectStore('files').get(id(key)));if(file?.hash===location.hash)transaction.objectStore('locations').put(location,id(key));await done;clearCheckpoint(key,location);});},
 async getBookmarks(key:ReaderKey,hash:string):Promise<ReaderBookmark[]>{
  const db=await database(),transaction=db.transaction(['files','bookmarks'],'readonly');
  const [file,saved]=await Promise.all([value<ReaderFile>(transaction.objectStore('files').get(id(key))),value<unknown>(transaction.objectStore('bookmarks').get(id(key)))]);
  return file?.hash===hash?bookmarks(saved,hash).sort((a,b)=>b.createdAt-a.createdAt):[];
 },
 addBookmark(key:ReaderKey,bookmark:ReaderBookmark):Promise<void>{return serial(key.userId,async()=>{
  if(!validBookmark(bookmark))throw new TypeError('Invalid reader bookmark');
  const record:ReaderBookmark={id:bookmark.id,hash:bookmark.hash,cfi:bookmark.cfi,sectionHref:bookmark.sectionHref,sectionLabel:bookmark.sectionLabel,excerpt:bookmark.excerpt,createdAt:bookmark.createdAt,updatedAt:bookmark.updatedAt};
  const db=await database(),transaction=db.transaction(['files','bookmarks'],'readwrite'),done=finished(transaction),store=transaction.objectStore('bookmarks');
  const [file,saved]=await Promise.all([value<ReaderFile>(transaction.objectStore('files').get(id(key))),value<unknown>(store.get(id(key)))]);
  if(file?.hash===record.hash){const items=bookmarks(saved,record.hash);if(!items.some(item=>item.cfi===record.cfi||item.id===record.id))store.put([...items,record],id(key));}
  await done;
 });},
 removeBookmark(key:ReaderKey,hash:string,bookmarkId:string):Promise<void>{return serial(key.userId,async()=>{
  const db=await database(),transaction=db.transaction(['files','bookmarks'],'readwrite'),done=finished(transaction),store=transaction.objectStore('bookmarks');
  const [file,saved]=await Promise.all([value<ReaderFile>(transaction.objectStore('files').get(id(key))),value<unknown>(store.get(id(key)))]);
  if(file?.hash===hash)store.put(bookmarks(saved,hash).filter(item=>item.id!==bookmarkId),id(key));await done;
 });},
 async getSettings(userId:string){const saved=await get<ReaderSettings>('settings',userId);return normalizeReaderSettings(saved||{...defaultReaderSettings,animation:!window.matchMedia('(prefers-reduced-motion: reduce)').matches});},
 saveSettings(userId:string,settings:ReaderSettings){return serial(userId,async()=>{const db=await database(),transaction=db.transaction('settings','readwrite'),done=finished(transaction);transaction.objectStore('settings').put(normalizeReaderSettings(settings),userId);await done;});},
 clearUser(userId:string){return serial(userId,async()=>{
  try{for(const name of Object.keys(localStorage))if(name.startsWith(checkpointPrefix)&&ownedBy(name.slice(checkpointPrefix.length),userId))localStorage.removeItem(name);}catch{}
  const db=await database(),transaction=db.transaction(['files','locations','settings','bookmarks'],'readwrite'),done=finished(transaction);
  for(const name of ['files','locations','bookmarks']){const request=transaction.objectStore(name).openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;if(ownedBy(cursor.key,userId))cursor.delete();cursor.continue();};}
  transaction.objectStore('settings').delete(userId);await done;
 });}
};

