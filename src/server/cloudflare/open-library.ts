import type {Env} from './env';
import type {OpenLibraryResult} from '../../lib/bookshelf/open-library';
import {coverId,libraryId} from '../../lib/bookshelf/open-library';
import {validIsbn} from '../../lib/bookshelf/normalize';
import {authRuntime} from './auth';
import {assertOrigin,body} from './security';
import {DomainError,fail,json} from './errors';
import {lookupJisu} from './isbn-jisu';

const origin='https://openlibrary.org',MONTH=28*86400000;
function object(value:unknown):Record<string,unknown>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function text(value:unknown,max:number):string{return typeof value==='string'?[...value.trim().replace(/\s+/g,' ')].slice(0,max).join(''):'';}
async function cacheRead<T>(env:Env,key:string):Promise<T|null>{const row=await env.DB.prepare('SELECT data FROM open_library_cache WHERE cache_key=? AND expires_at>?').bind(key,Date.now()).first<{data:string}>();if(!row)return null;try{return JSON.parse(row.data);}catch{return null;}}
async function cacheWrite(env:Env,key:string,data:unknown,ttl=MONTH){const now=Date.now();await env.DB.batch([env.DB.prepare('INSERT INTO open_library_cache(cache_key,data,expires_at) VALUES(?,?,?) ON CONFLICT(cache_key) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at').bind(key,JSON.stringify(data),now+ttl),env.DB.prepare('DELETE FROM open_library_cache WHERE expires_at<?').bind(now)]);}

async function pace(env:Env,deadline:number){
 for(let attempt=0;attempt<5;attempt++){
  if(Date.now()>=deadline)fail('OPEN_LIBRARY_BUSY',503,true);
  const rate=await authRuntime(env).claimOpenLibraryRequest();if(rate.allowed)return;
  await new Promise(resolve=>setTimeout(resolve,Math.min(1000,rate.retryAfterSeconds*1000)));
 }
 fail('OPEN_LIBRARY_BUSY',503,true);
}
async function getJson(env:Env,path:string,deadline:number):Promise<Record<string,unknown>|null>{
 let url=new URL(path,origin);
 for(let redirects=0;redirects<3;redirects++){
  await pace(env,deadline);
  try{
   const response=await fetch(url.href,{method:'GET',redirect:'manual',headers:{accept:'application/json','user-agent':`Reader/1.0 (+${env.APP_ORIGIN})`},signal:AbortSignal.timeout(Math.max(1,Math.min(6000,deadline-Date.now())))});
   if([301,302,303,307,308].includes(response.status)){
    const location=response.headers.get('location');await response.body?.cancel();if(!location)fail('OPEN_LIBRARY_INVALID',502);
    const next=new URL(location,url);if(next.origin!==origin||next.username||next.password||next.search||next.hash||!/^\/(books\/OL[1-9][0-9]{0,15}M|authors\/OL[1-9][0-9]{0,15}A)\.json$/.test(next.pathname))fail('OPEN_LIBRARY_INVALID',502);
    url=next;continue;
   }
   if(response.status===404){await response.body?.cancel();return null;}
   if(!response.ok){await response.body?.cancel();fail(response.status===429?'OPEN_LIBRARY_BUSY':'OPEN_LIBRARY_UNAVAILABLE',502,true);}
   const reader=response.body?.getReader();if(!reader)fail('OPEN_LIBRARY_INVALID',502);
   const chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>256*1024){await reader.cancel();fail('OPEN_LIBRARY_INVALID',502);}chunks.push(value);}}finally{reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
   let parsed:unknown;try{parsed=JSON.parse(new TextDecoder().decode(bytes));}catch{fail('OPEN_LIBRARY_INVALID',502);}
   if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail('OPEN_LIBRARY_INVALID',502);return object(parsed);
  }catch(error){if(error instanceof DomainError)throw error;fail('OPEN_LIBRARY_UNAVAILABLE',502,true);}
 }
 fail('OPEN_LIBRARY_INVALID',502);
}
export async function lookupOpenLibrary(env:Env,isbn:string):Promise<OpenLibraryResult>{
 const key='isbn:'+isbn,cached=await cacheRead<OpenLibraryResult>(env,key);if(cached)return cached;
 const deadline=Date.now()+20000,edition=await getJson(env,'/isbn/'+isbn+'.json',deadline);
 if(!edition){const missing={found:false as const,isbn};await cacheWrite(env,key,missing,3600000);return missing;}
 const title=text(edition.title,120),editionId=typeof edition.key==='string'?libraryId(edition.key.replace(/^\/books\//,''),'M'):null;
 if(!title||!editionId)fail('OPEN_LIBRARY_INVALID',502);
 const warnings:string[]=[],authorRows=Array.isArray(edition.authors)?edition.authors:[],authorKeys=[...new Set(authorRows.map(r=>object(r).key).filter((v):v is string=>typeof v==='string'&&/^\/authors\/OL[1-9][0-9]{0,15}A$/.test(v)))];
 const names:string[]=[];
 for(const authorKey of authorKeys.slice(0,4)){
  let author=await cacheRead<{name:string}>(env,authorKey);
  if(!author){const data=await getJson(env,authorKey+'.json',deadline);author={name:text(data?.name,100)};if(author.name)await cacheWrite(env,authorKey,author);}
  if(author.name)names.push(author.name);
 }
 if(!names.length||names.length<authorKeys.length||authorKeys.length<authorRows.length)warnings.push('作者资料不完整，请核对或手动补充。');
 if([...String(edition.title)].length>120||[...names.join(' / ')].length>100)warnings.push('书名或作者较长，已按书架字数限制截取，请核对。');
 const covers=Array.isArray(edition.covers)?edition.covers:[],work=Array.isArray(edition.works)?object(edition.works[0]).key:null;
 const result:OpenLibraryResult={found:true,isbn,title,author:text(names.join(' / '),100),openLibraryCoverId:covers.map(coverId).find(Boolean)||null,openLibraryEditionId:editionId,openLibraryWorkId:typeof work==='string'?libraryId(work.replace(/^\/works\//,''),'W'):null,warnings};
 if(!result.openLibraryCoverId)warnings.push('此版本暂无封面，将保留原封面或使用文字封面。');
 // Partial author results can be retried sooner. Saving a book does not requery its metadata.
 await cacheWrite(env,key,result,warnings.length?3600000:MONTH);return result;
}
export async function lookupIsbn(env:Env,isbn:string):Promise<OpenLibraryResult>{
 if(!env.ISBN_JISU_APPCODE?.trim())return lookupOpenLibrary(env,isbn);
 const key='isbn:jisu-v1:'+isbn,cached=await cacheRead<OpenLibraryResult>(env,key);if(cached)return cached;
 let primary:OpenLibraryResult|undefined;
 try{primary=await lookupOpenLibrary(env,isbn);}catch(error){if(!(error instanceof DomainError)||!/^OPEN_LIBRARY_(UNAVAILABLE|BUSY|INVALID)$/.test(error.code))throw error;}
 if(primary?.found&&primary.author&&primary.openLibraryCoverId)return {...primary,provider:'openlibrary'};
 let secondary:OpenLibraryResult;
 try{secondary=await lookupJisu(env,isbn);}catch(error){if(primary?.found)return {...primary,provider:'openlibrary',warnings:[...primary.warnings,'兜底资料暂时无法取得，可保留当前结果并手动补充。']};throw error;}
 if(!secondary.found){if(primary?.found)return primary;const missing={found:false as const,isbn};await cacheWrite(env,key,missing,3600000);return missing;}
 const result:OpenLibraryResult=primary?.found?{...primary,author:primary.author||secondary.author,coverUrl:primary.openLibraryCoverId?null:secondary.coverUrl,provider:'openlibrary+jisu',warnings:primary.warnings.filter(w=>!(w.startsWith('作者资料')&&!primary.author&&secondary.author)&&!w.startsWith('此版本暂无'))}:secondary;
 result.warnings.push('已使用极速数据兜底资料，请确认书籍版本一致。');
 if(!result.author&&!result.warnings.some(w=>w.startsWith('作者资料')))result.warnings.push('作者资料不完整，请核对或手动补充。');
 if(!result.openLibraryCoverId&&!result.coverUrl)result.warnings.push('此版本暂无封面，将保留原封面或使用文字封面。');
 if(result.coverUrl)result.warnings.push('兜底封面由第三方提供，链接可能过期；加载失败时使用文字封面。');
 await cacheWrite(env,key,result,result.author&&!result.warnings.some(w=>w.startsWith('作者资料'))&&(result.openLibraryCoverId||result.coverUrl)?MONTH:3600000);return result;
}
export async function routeIsbnLookup(request:Request,env:Env):Promise<Response>{
 if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);
 const actor=await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}));if(!actor)fail('UNAUTHENTICATED',401);
 const input=await body<Record<string,unknown>>(request,512);if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='isbn'))fail('INVALID_INPUT');
 const isbn=typeof input.isbn==='string'?input.isbn.replace(/[\s-]/g,'').toUpperCase():'';if(!validIsbn(isbn))fail('INVALID_ISBN');
 const rate=await authRuntime(env).consumeBookLookupRate(actor.userId);if(!rate.allowed){const response=json({error:{code:'RATE_LIMITED',message:'RATE_LIMITED',retryable:true,retryAfterSeconds:rate.retryAfterSeconds}},429);response.headers.set('retry-after',String(rate.retryAfterSeconds));return response;}
 return json(await lookupIsbn(env,isbn));
}
