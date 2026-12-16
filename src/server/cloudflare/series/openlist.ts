import {DOMParser,type Element} from '@xmldom/xmldom';
import type {SeriesFolder,SeriesMediaKind,SeriesPreviewFile} from '../../../lib/series/types';
import {DomainError,fail} from '../errors';
import type {Env} from '../env';

const dav='DAV:';
const listingLimit=1024*1024;
const folderLimit=600;
const properties='<propfind xmlns="DAV:"><prop><resourcetype/><getcontentlength/><getetag/><getlastmodified/></prop></propfind>';
const descendants=(element:Element,name:string)=>Array.from(element.getElementsByTagNameNS(dav,name));
const value=(element:Element,name:string)=>descendants(element,name)[0]?.textContent?.trim()??'';

function httpsOrigins(value:string|undefined){
 return [...new Set((value||'').split(',').flatMap(input=>{
  const origin=input.trim();
  try{return new URL(origin).protocol==='https:'&&new URL(origin).origin===origin?[origin]:[];}catch{return [];}
 }))];
}

// Only the self-hosted transport checks public DNS addresses at socket connection time.
const acceptsPublicDomains=(env:Env)=>env.SERIES_PUBLIC_HTTPS===true&&!env.SERIES_OPENLIST_ORIGINS?.trim();
export const canImportSeries=(env:Env)=>acceptsPublicDomains(env)||httpsOrigins(env.SERIES_OPENLIST_ORIGINS).length>0;

export function allowsOpenList(env:Env,origin:string){
 return acceptsPublicDomains(env)?isHttpsDomain(origin):httpsOrigins(env.SERIES_OPENLIST_ORIGINS).includes(origin);
}

function isHttpsDomain(origin:string){
 try{
  const url=new URL(origin);
  const host=url.hostname;
  return origin===url.origin&&url.protocol==='https:'&&host.includes('.')&&
   /^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/.test(host)&&!host.endsWith('.local')&&!host.endsWith('.localhost');
 }catch{return false;}
}

export function seriesFolder(path:unknown):string{
 if(typeof path!=='string'||path.length>700||!path.startsWith('/'))fail('INVALID_INPUT');
 if(path==='/')return path;
 if(path.slice(1).split('/').some(part=>!part||part==='.'||part==='..'||/[\x00-\x1f\x7f\\]|%(?:2[ef]|5c|00)/i.test(part)))
  fail('INVALID_INPUT');
 return path;
}

function davUrl(origin:string,path:string){
 return origin+'/dav'+seriesFolder(path).split('/').map(encodeURIComponent).join('/');
}

function directChild(href:string,origin:string,folder:string){
 try{
  if(!href||/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(href)||/%2f|%5c/i.test(href))return null;
  const url=new URL(href,origin+'/dav/');
  if(url.origin!==origin||url.username||url.password||url.search||url.hash||!url.pathname.startsWith('/dav/'))return null;
  const path=seriesFolder(decodeURIComponent(url.pathname.slice(4)).replace(/\/$/,'')||'/');
  const prefix=folder==='/'?folder:folder+'/';
  if(!path.startsWith(prefix))return null;
  const name=path.slice(prefix.length);
  return name&&!name.includes('/')?{path,name}:null;
 }catch{return null;}
}

async function xmlText(response:Response,signal:AbortSignal){
 const reader=response.body?.getReader();
 if(!reader)fail('SERIES_BAD_LIST',502);
 let total=0;
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let text='';
 try{
  for(;;){
   signal.throwIfAborted();
   const chunk=await reader.read();
   if(chunk.done)break;
   total+=chunk.value.byteLength;
   if(total>listingLimit){await reader.cancel();fail('SERIES_DIRECTORY_TOO_LARGE',413);}
   text+=decoder.decode(chunk.value,{stream:true});
  }
  return text+decoder.decode();
 }finally{reader.releaseLock();}
}

export function openList(env:Env,origin:string,credential:{username:string;password:string}){
 if(!allowsOpenList(env,origin))fail('SERIES_ORIGIN_DISABLED',403);
 const auth='Basic '+btoa(String.fromCharCode(...new TextEncoder().encode(credential.username+':'+credential.password)));
 const mediaOrigins=env.SERIES_MEDIA_REDIRECT_ORIGINS?.trim();
 const allowedMedia=httpsOrigins(mediaOrigins);
 const dynamicMedia=env.SERIES_PUBLIC_HTTPS===true&&!mediaOrigins;
 const maxRedirects=env.SERIES_PUBLIC_HTTPS===true?5:1;
 async function call(path:string,init:RequestInit,signal:AbortSignal,timeout:AbortSignal,allowMediaRedirect=false){
  let current=davUrl(origin,path);
  let response:Response;
  try{
   response=await fetch(current,{...init,redirect:'manual',cache:'no-store',
    signal:AbortSignal.any([signal,timeout]),headers:{Authorization:auth,...init.headers}});
  }catch{fail('SERIES_UPSTREAM',502,true);}
  for(let hop=0;response.status>=300&&response.status<400;hop++){
   const location=response.headers.get('location');
   await response.body?.cancel();
   let redirect:URL;
   try{redirect=new URL(location||'',current);}catch{fail('SERIES_REDIRECT',502);}
   if(!location||hop>=maxRedirects||!allowMediaRedirect||![301,302,303,307,308].includes(response.status)||
      redirect.username||redirect.password||redirect.hash||
      !(dynamicMedia?isHttpsDomain(redirect.origin):allowedMedia.includes(redirect.origin)))
    fail('SERIES_REDIRECT',502);
   // 每跳沿用 Range 和同一超时，只有第一次 WebDAV 请求带凭证。
   current=redirect.href;
   try{response=await fetch(current,{...init,redirect:'manual',cache:'no-store',signal:AbortSignal.any([signal,timeout])});}
   catch{fail('SERIES_UPSTREAM',502,true);}
  }
  if(response.status===401||response.status===403){
   await response.body?.cancel();fail(response.status===401?'SERIES_BAD_LOGIN':'SERIES_DAV_DENIED',422);
  }
  if(response.status===404){await response.body?.cancel();fail('SERIES_FILE_MISSING',404);}
  return response;
 }

 // Retry only the read-only listing, within the client's 30-second timeout.
 async function readDirectory(path:string,signal:AbortSignal){
  for(const ms of [11000,15000]){
   signal.throwIfAborted();
   const timeout=AbortSignal.timeout(ms);
   try{
    const response=await call(path,{method:'PROPFIND',headers:{Depth:'1','Content-Type':'application/xml'},body:properties},signal,timeout);
    if(response.status===207)return await xmlText(response,AbortSignal.any([signal,timeout]));
    await response.body?.cancel();
    if(![408,500,502,503,504].includes(response.status))fail('SERIES_BAD_LIST',502);
   }catch(error){
    signal.throwIfAborted();
    if(error instanceof DomainError&&!error.retryable)throw error;
    if(!(error instanceof DomainError)&&!timeout.aborted&&!(error instanceof TypeError))throw error;
   }
  }
  fail('SERIES_UPSTREAM',502,true);
 }

 return {
  async list(path:string,signal:AbortSignal){
   const xml=await readDirectory(path,signal);
   if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))fail('SERIES_BAD_LIST',502);
   let root:Element|null;
   try{
    root=new DOMParser({onError:level=>{if(level!=='warning')throw Error();}}).parseFromString(xml,'application/xml').documentElement;
   }catch{fail('SERIES_BAD_LIST',502);}
   if(root?.namespaceURI!==dav||root.localName!=='multistatus')fail('SERIES_BAD_LIST',502);
   const entries=descendants(root,'response');
   if(entries.length>folderLimit+1)fail('SERIES_DIRECTORY_TOO_LARGE',413);
   const folders:SeriesFolder[]=[],files:SeriesPreviewFile[]=[];
   const seen=new Set<string>();
   for(const entry of entries){
    const child=directChild(value(entry,'href'),origin,path);
    if(!child||seen.has(child.path))continue;
    const prop=descendants(entry,'propstat').find(stat=>/\s200(?:\s|$)/.test(value(stat,'status')));
    if(!prop)continue;
    seen.add(child.path);
    if(descendants(prop,'collection').length){folders.push(child);continue;}
    const ext=/\.(pdf|mp3)$/i.exec(child.name)?.[1].toLowerCase();
    if(!ext)continue;
    const bytes=Number(value(prop,'getcontentlength'));
    if(!Number.isSafeInteger(bytes)||bytes<=0)fail('SERIES_FILE_SIZE',502);
    files.push({...child,kind:ext==='pdf'?'pdf':'audio',bytes,stamp:(value(prop,'getetag')||value(prop,'getlastmodified')).slice(0,200)||null});
   }
   return {folders:folders.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')),files};
  },

  async media(path:string,kind:SeriesMediaKind,bytes:number,request:Request){
   const range=request.headers.get('range');
   const headers=new Headers({
    'accept-ranges':'bytes','cache-control':'private, no-store','cross-origin-resource-policy':'same-origin',
    'content-type':kind==='pdf'?'application/pdf':'audio/mpeg','x-content-type-options':'nosniff',
    'content-security-policy':"sandbox; default-src 'none'"
   });
   const head=request.method==='HEAD';
   const interval=range?mediaInterval(range,bytes):{start:0,end:bytes-1};
   if(!interval){
    headers.set('content-range','bytes */'+bytes);
    return new Response(null,{status:416,headers});
   }
   const {start,end}=interval;
   const upstreamEnd=head?start:end;
   async function fetchRange(timeout:number){
    const timer=new AbortController();
    const handle=setTimeout(()=>timer.abort(),timeout);
    try{
     return await call(path,{method:'GET',headers:{
      Range:'bytes='+start+'-'+upstreamEnd,'Accept-Encoding':'identity'
     }},request.signal,timer.signal,true);
    }finally{clearTimeout(handle);}
   }
   let response:Response;
   try{
    response=await fetchRange(12000);
    if(kind==='pdf'&&[408,500,502,503,504].includes(response.status)){
     await response.body?.cancel();
     fail('SERIES_UPSTREAM',502,true);
    }
   }
   catch(error){
    if(request.signal.aborted||kind!=='pdf'||(error as {code?:string})?.code!=='SERIES_UPSTREAM')throw error;
    response=await fetchRange(24000);
   }
   if(response.status>=500){
    await response.body?.cancel();
    fail('SERIES_UPSTREAM',502,true);
   }
   const size=upstreamEnd-start+1;
   const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
   const accepted=kind==='pdf'?['application/pdf','application/octet-stream']:
    ['audio/mpeg','audio/mp3','audio/x-mpeg','application/octet-stream'];
   const encoding=response.headers.get('content-encoding');
   const contentLength=response.headers.get('content-length');
   if(response.status!==206||response.headers.get('content-range')!=='bytes '+start+'-'+upstreamEnd+'/'+bytes||
      (contentLength!==null&&Number(contentLength)!==size)||(encoding&&encoding!=='identity')||
      (type&&!accepted.includes(type))||!response.body){
    await response.body?.cancel();
    fail(response.status===416?'SERIES_FILE_CHANGED':'SERIES_RANGE_UNAVAILABLE',502);
   }
   const length=end-start+1;
   headers.set('content-length',String(length));
   if(range)headers.set('content-range','bytes '+start+'-'+end+'/'+bytes);
   if(head){await response.body.cancel();return new Response(null,{status:range?206:200,headers});}
   // 限制上游交付的字节数，即使其未设置 Content-Length，也不会把余下文件写给浏览器。
   let delivered=0;
   const stream=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller){
     delivered+=chunk.byteLength;
     if(delivered>length){controller.error(Error('SERIES_RANGE_UNAVAILABLE'));return;}
     controller.enqueue(chunk);
    },
    flush(){if(delivered!==length)throw Error('SERIES_RANGE_UNAVAILABLE');}
   }));
   return new Response(stream,{status:range?206:200,headers});
  }
 };
}

function mediaInterval(value:string,size:number){
 const match=/^bytes=(\d{0,16})-(\d{0,16})$/.exec(value);
 if(!match||!match[1]&&!match[2])return null;
 const first=match[1]?Number(match[1]):null;
 const last=match[2]?Number(match[2]):null;
 if(first!==null&&!Number.isSafeInteger(first)||last!==null&&!Number.isSafeInteger(last))return null;
 if(first===null)return last?{start:Math.max(0,size-last),end:size-1}:null;
 const end=last===null?size-1:Math.min(size-1,last);
 return first<=end?{start:first,end}:null;
}
