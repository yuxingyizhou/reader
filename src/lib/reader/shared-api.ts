import {apiFetch,ApiError,identityVersion,subscribeIdentityInvalidation} from '../auth-client';
import {ReaderError} from './types';
import type {SharedUpload,UploadPage} from './shared-types';

export function sharedError(error:unknown){
 const code=error instanceof ApiError?error.code:error instanceof ReaderError?error.code:'';
 return ({READER_STORAGE_UNCONFIGURED:'私人文件服务还未配置，请联系管理员。本地阅读仍可使用。',LOGIN_REQUIRED:'请登录邮箱账户后使用个人书架。',UNAUTHENTICATED:'请先登录，再打开个人书架。',FORBIDDEN:'只有上传者或管理员能删除这个文件。',LIBRARY_FULL:'个人书架空间已满，请联系管理员清理后重试。',UPLOAD_EXPIRED:'上传准备已过期，请重新选择文件。',UPLOAD_CONFLICT:'这次上传已处理，请刷新列表后重试。',INVALID_EPUB:'文件校验未通过，请换一份完整的 EPUB。',TOO_LARGE:'单份 EPUB 最多 30 MiB。',PAYLOAD_TOO_LARGE:'单份 EPUB 最多 30 MiB，展开后最多 150 MiB。',DRM_UNSUPPORTED:'这份 EPUB 含加密资源，暂不支持。',UNSUPPORTED_LAYOUT:'暂时支持可调整字号的 EPUB，固定版式书籍尚不支持。',NOT_FOUND:'这份私人文件已被撤下，请刷新列表。',IDENTITY_CHANGED:'账户已变化，请重新打开书库。'} as Record<string,string>)[code]||'操作没有完成，请稍后重试。';
}
export async function inspectEpub(file:File,signal:AbortSignal){
 if(file.size>30*1024*1024)throw new ReaderError('TOO_LARGE');
 const {openReaderArchive}=await import('./archive');const archive=await openReaderArchive(file,signal);
 try{
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(await archive.read(archive.packagePath)),'application/xml');
  if(doc.querySelector('parsererror')||!doc.getElementsByTagName('spine').length)throw new ReaderError('INVALID_EPUB');
  signal.throwIfAborted();
  return {title:(doc.getElementsByTagNameNS('*','title')[0]?.textContent||'').trim().slice(0,120),author:(doc.getElementsByTagNameNS('*','creator')[0]?.textContent||'').trim().slice(0,100)};
 }finally{archive.dispose();}
}
export function listUploads(bookId?:string,page=1,signal?:AbortSignal,hash?:string,management=false){return apiFetch<UploadPage>(`/api/reader/uploads?page=${page}${bookId?'&bookId='+encodeURIComponent(bookId):''}${hash?'&hash='+encodeURIComponent(hash):''}${management?'&management=1':''}`,{signal});}
export async function deleteUpload(upload:SharedUpload){await apiFetch(`/api/reader/uploads/${upload.id}/delete`,{method:'POST',body:JSON.stringify({confirmation:upload.filename})});}
export async function uploadEpub(bookId:string,file:File,signal:AbortSignal,onProgress?:(percent:number)=>void){
 const epoch=identityVersion(),controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});const unsubscribe=subscribeIdentityInvalidation(abort);let id='';
 try{
  if(signal.aborted)controller.abort();await inspectEpub(file,controller.signal);
  const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');controller.signal.throwIfAborted();if(epoch!==identityVersion())throw new ApiError('IDENTITY_CHANGED');
  const reservation=await apiFetch<{id:string;existing?:boolean}>('/api/reader/uploads',{method:'POST',signal:controller.signal,body:JSON.stringify({bookId,filename:file.name,bytes:file.size,sha256,reuse:true})});if(reservation.existing){controller.signal.throwIfAborted();if(epoch!==identityVersion())throw new ApiError('IDENTITY_CHANGED');onProgress?.(100);return;}id=reservation.id;controller.signal.throwIfAborted();
  await new Promise<void>((resolve,reject)=>{
   const xhr=new XMLHttpRequest(),stop=()=>xhr.abort();controller.signal.addEventListener('abort',stop,{once:true});
   xhr.open('PUT',`/api/reader/uploads/${id}/body`);xhr.setRequestHeader('content-type','application/epub+zip');xhr.timeout=180000;
   xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress?.(Math.min(99,Math.round(e.loaded/e.total*100)));};
   xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve();else{let code='SERVICE_UNAVAILABLE';try{code=JSON.parse(xhr.responseText).error.code;}catch{}reject(new ApiError(code));}};
   xhr.onerror=xhr.ontimeout=()=>reject(new ApiError('SERVICE_UNAVAILABLE'));xhr.onabort=()=>reject(new DOMException('Cancelled','AbortError'));xhr.onloadend=()=>controller.signal.removeEventListener('abort',stop);xhr.send(file);
  });controller.signal.throwIfAborted();if(epoch!==identityVersion())throw new ApiError('IDENTITY_CHANGED');onProgress?.(100);
 }catch(error){
  // A cancelled or failed upload must not hold a reservation until expiry.
  if(id&&epoch===identityVersion())void apiFetch(`/api/reader/uploads/${id}/delete`,{method:'POST',body:JSON.stringify({confirmation:file.name})}).catch(()=>{});
  throw error;
 }finally{unsubscribe();signal.removeEventListener('abort',abort);}
}
export async function downloadEpub(upload:SharedUpload,signal:AbortSignal):Promise<File>{
 const epoch=identityVersion(),controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});const unsub=subscribeIdentityInvalidation(abort);
 try{
  if(signal.aborted)controller.abort();const response=await fetch(`/api/reader/uploads/${upload.id}/content`,{credentials:'same-origin',cache:'no-store',signal:controller.signal});
  if(!response.ok){const data=await response.json().catch(()=>null) as {error?:{code?:string}}|null;throw new ApiError(data?.error?.code||'SERVICE_UNAVAILABLE');}
  if(Number(response.headers.get('content-length'))!==upload.bytes||upload.bytes>30*1024*1024)throw new ReaderError('INVALID_EPUB');
  const blob=await response.blob();controller.signal.throwIfAborted();if(epoch!==identityVersion())throw new ApiError('IDENTITY_CHANGED');
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');if(hash!==upload.sha256||blob.size!==upload.bytes)throw new ReaderError('INVALID_EPUB');
  return new File([blob],upload.filename,{type:'application/epub+zip'});
 }finally{unsub();signal.removeEventListener('abort',abort);}
}
