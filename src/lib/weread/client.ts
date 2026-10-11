import {normalizeCandidate} from '../bookshelf/normalize';
import type {ImportPreviewData} from '../bookshelf/types';
import type {WereadProgress} from './types';
const GATEWAY='https://i.weread.qq.com/api/agent/gateway';
export const SKILL_VERSION='1.0.5';
export async function readLimitedJson(response:Response,limit:number):Promise<any>{
 if(Number(response.headers.get('content-length'))>limit)throw Error('RESPONSE_TOO_LARGE');
 const reader=response.body?.getReader();if(!reader)throw Error('UPSTREAM_INVALID');let size=0;const chunks:Uint8Array[]=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error('RESPONSE_TOO_LARGE');chunks.push(value);}}
 catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('UPSTREAM_INVALID');}
}
// Each preview is bounded to twenty external calls, with at most two in flight.
export async function loadWereadProgress(apiKey:string,ids:string[],{fetcher,signal}:{fetcher:typeof fetch;signal:AbortSignal}):Promise<{items:WereadProgress[];failed:string[]}>{
 if(!ids.length||ids.length>20||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id||id.length>200))throw Error('INVALID_INPUT');
 const stop=new AbortController(),total=AbortSignal.any([signal,stop.signal,AbortSignal.timeout(25_000)]),items:WereadProgress[]=[],failed:string[]=[];let cursor=0,stopped=false;
 await Promise.all([0,1].map(async()=>{while(cursor<ids.length&&!stopped){const externalId=ids[cursor++];
  try{
   const r=await fetcher(GATEWAY,{method:'POST',redirect:'manual',cache:'no-store',signal:AbortSignal.any([total,AbortSignal.timeout(8000)]),headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({api_name:'/book/getprogress',skill_version:SKILL_VERSION,bookId:externalId})});
   if(r.status===401||r.status===403)throw Error('KEY_REJECTED');if(r.status===429)throw Error('UPSTREAM_RATE_LIMITED');if(!r.ok)throw Error('UPSTREAM_INVALID');
   const data=await readLimitedJson(r,100_000);if(data&&typeof data==='object'&&'upgrade_info' in data)throw Error('UPGRADE_REQUIRED');if(stopped)return;
   // Live gateway readingTime matches ordinary reading totals; recordReadingTime is a separate counter.
   const b=data?.book;if(data?.errcode!=null&&data.errcode!==0||!b||data.bookId!=null&&data.bookId!==externalId||!Number.isInteger(b.progress)||b.progress<0||b.progress>100||!Number.isSafeInteger(b.readingTime)||b.readingTime<0||b.readingTime>10_000_000_000||b.updateTime!=null&&(typeof b.updateTime!=='number'||!Number.isFinite(b.updateTime)||b.updateTime<0))throw Error('UPSTREAM_INVALID');
   items.push({externalId,status:b.progress===100&&date(b.finishTime)?'read':b.progress>0||b.readingTime>0||b.isStartReading===1||b.isStartReading===true?'reading':'want',lastReadAt:date(b.updateTime),seconds:b.readingTime,progress:b.progress});
  }catch(e){if(e instanceof Error&&['KEY_REJECTED','UPSTREAM_RATE_LIMITED','UPGRADE_REQUIRED'].includes(e.message)){stopped=true;stop.abort();throw e;}if(stopped)return;if(total.aborted)throw Error('UPSTREAM_TIMEOUT');failed.push(externalId);}
 }}));
 return {items:items.sort((a,b)=>ids.indexOf(a.externalId)-ids.indexOf(b.externalId)),failed:ids.filter(id=>failed.includes(id))};
}
export function planWereadBatches<T extends {entryId:string;externalId:string}>(targets:T[]):T[][]{
 const groups=new Map<string,T[]>();for(const target of targets){const group=groups.get(target.entryId)||[];group.push(target);groups.set(target.entryId,group);}
 const result:T[][]=[];let batch:T[]=[];
 for(const group of groups.values()){if(group.length>20)throw Error('TOO_MANY_EDITIONS');if(batch.length+group.length>20){result.push(batch);batch=[];}batch.push(...group);}
 if(batch.length)result.push(batch);return result;
}
function date(seconds:unknown):string|null{if(typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<=0)return null;const d=new Date(seconds*1000);return Number.isFinite(d.getTime())?d.toISOString():null;}
export async function loadWereadPreview(apiKey:string,{fetcher,signal}:{fetcher:typeof fetch;signal:AbortSignal}):Promise<ImportPreviewData>{
 const total=AbortSignal.any([signal,AbortSignal.timeout(20_000)]);
 async function gateway(api_name:string,params:Record<string,unknown>={}){
  try{const r=await fetcher(GATEWAY,{method:'POST',redirect:'manual',cache:'no-store',signal:AbortSignal.any([total,AbortSignal.timeout(10_000)]),headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({api_name,skill_version:SKILL_VERSION,...params})});
   if(r.status===401||r.status===403)throw Error('KEY_REJECTED');if(r.status===429)throw Error('UPSTREAM_RATE_LIMITED');if(!r.ok)throw Error('UPSTREAM_INVALID');
   const data=await readLimitedJson(r,8_000_000);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('UPSTREAM_INVALID');
   if('upgrade_info' in data)throw Error('UPGRADE_REQUIRED');if(data.errcode!=null&&data.errcode!==0)throw Error('UPSTREAM_INVALID');return data;
  }catch(e){if(total.aborted||e instanceof Error&&['TimeoutError','AbortError'].includes(e.name))throw Error('UPSTREAM_TIMEOUT');throw e;}
 }
 const data=await gateway('/shelf/sync');if(!Array.isArray(data.books)||data.books.length>10000)throw Error(data.books?.length>10000?'RESPONSE_TOO_LARGE':'UPSTREAM_INVALID');
 const items=data.books.map((b:any,i:number)=>normalizeCandidate({title:b.title,author:b.author,externalId:b.bookId,coverUrl:b.cover,sourceUrl:b.readerLink||b.deepLink,externalReadAt:date(b.readUpdateTime),status:b.finishReading===1?'read':null,sourcePrivate:b.secret===1},'weread',i));
 // Missing source IDs must not be replaced by file-derived identities.
 data.books.forEach((b:any,i:number)=>{if(typeof b.bookId!=='string'||!b.bookId.trim())items[i].issues.push('微信书目缺少来源 ID');});
 const warnings:string[]=[],recent=items.filter((x:any)=>x.status!=='read'&&!x.issues.length).sort((a:any,b:any)=>(b.externalReadAt||'').localeCompare(a.externalReadAt||'')).slice(0,5);
 let cursor=0;await Promise.all([0,1].map(async()=>{while(cursor<recent.length){const item=recent[cursor++];try{const result=await gateway('/book/getprogress',{bookId:item.externalId}),b=result.book;
   if(!b||!Number.isInteger(b.progress)||b.progress<0||b.progress>100)throw Error('UPSTREAM_INVALID');item.externalProgress=b.progress;
   item.status=b.progress===100?date(b.finishTime)?'read':null:b.progress>0||b.isStartReading===1||b.isStartReading===true?'reading':null;
  }catch(e){if(String(e).includes('UPGRADE_REQUIRED')||total.aborted)throw e;warnings.push('部分近期书籍的进度暂未取得，请手动确认状态。');item.status=null;}
 }}));
 const albums=Array.isArray(data.albums)?data.albums.length:0,articleCollection=Boolean(data.mp&&typeof data.mp==='object'&&Object.keys(data.mp).length);
 return {items,total:items.length,invalid:items.filter((x:any)=>x.issues.length).length,detected:{ebooks:items.length,albums,articleCollection},warnings:[...new Set(warnings)]};
}
