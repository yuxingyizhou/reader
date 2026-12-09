import type {Env} from '../env';
import type {OpenLibraryResult} from '../../../lib/bookshelf/open-library';
import {safeCoverUrl} from '../../../lib/bookshelf/urls';
import {validIsbn} from '../../../lib/bookshelf/normalize';
import {authRuntime} from '../auth/auth';
import {DomainError,fail} from '../errors';
const endpoint='https://jisuisbn.market.alicloudapi.com/isbn/query';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const text=(v:unknown,max:number)=>typeof v==='string'?[...v.trim().replace(/\s+/g,' ')].slice(0,max).join(''):'';
function canonicalIsbn(v:unknown):string|null{
 if(typeof v!=='string')return null;const isbn=v.replace(/[\s-]/g,'').toUpperCase();if(!validIsbn(isbn))return null;if(isbn.length===13)return isbn;
 const prefix='978'+isbn.slice(0,9),sum=[...prefix].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);return prefix+((10-sum%10)%10);
}
export function jisuCoverUrl(value:unknown):string|null{
 if(typeof value!=='string')return null;
 try{const url=new URL(value);if(url.protocol==='http:'&&['api.jisuapi.com','pic1.jisuapi.cn'].includes(url.hostname))url.protocol='https:';return safeCoverUrl(url.href);}catch{return null;}
}
async function parseJson(response:Response):Promise<Record<string,unknown>>{
 const reader=response.body?.getReader();if(!reader)fail('ISBN_FALLBACK_INVALID',502);const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>256*1024){await reader.cancel();fail('ISBN_FALLBACK_INVALID',502);}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
 let raw:unknown;try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail('ISBN_FALLBACK_INVALID',502);}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('ISBN_FALLBACK_INVALID',502);return object(raw);
}
export async function lookupJisu(env:Env,isbn:string):Promise<OpenLibraryResult>{
 const code=env.ISBN_JISU_APPCODE?.trim();if(!code||!/^[A-Za-z0-9_-]{8,256}$/.test(code))fail('ISBN_FALLBACK_UNAVAILABLE',502);
 const claim=await authRuntime(env).claimIsbnFallbackRequest(isbn);if(!claim.allowed)fail('ISBN_FALLBACK_BUSY',503,true);
 try{
  const url=new URL(endpoint);url.searchParams.set('isbn',isbn);
  const response=await fetch(url.href,{method:'GET',redirect:'manual',headers:{accept:'application/json',authorization:'APPCODE '+code},signal:AbortSignal.timeout(8000)});
  if(!response.ok){await response.body?.cancel();fail(response.status===429?'ISBN_FALLBACK_BUSY':'ISBN_FALLBACK_UNAVAILABLE',502,response.status>=500||response.status===429);}
  const data=await parseJson(response);if(data.status===205||data.status==='205')return {found:false,isbn};if(data.status!==0&&data.status!=='0')fail('ISBN_FALLBACK_UNAVAILABLE',502);
  const rows=Array.isArray(data.result)?data.result:[data.result],book=rows.map(object).find(row=>[row.isbn,row.isbn10].some(value=>canonicalIsbn(value)===canonicalIsbn(isbn)));
  if(!book)fail('ISBN_FALLBACK_INVALID',502);const title=text(book.title,120),author=text(book.author,100);if(!title)fail('ISBN_FALLBACK_INVALID',502);
  return {found:true,isbn,title,author,coverUrl:jisuCoverUrl(book.pic),provider:'jisu',openLibraryCoverId:null,openLibraryEditionId:null,openLibraryWorkId:null,warnings:[]};
 }catch(error){if(error instanceof DomainError)throw error;fail('ISBN_FALLBACK_UNAVAILABLE',502,true);}
}
