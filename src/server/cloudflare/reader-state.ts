import type {Env} from './env';
import {authRuntime,coordinator} from './auth';
import {registered} from './reader-file-state';
import {assertOrigin,body} from './security';
import {fail,json} from './errors';
import {validateReaderScope,validateReaderSync} from './reader-state-validation';
import {readReaderState,readRecentReaderState} from './reader-state-store';
export async function routeReaderState(request:Request,env:Env):Promise<Response>{
 const actor=registered(await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}))),url=new URL(request.url);let data:unknown;
 if(url.pathname==='/api/reader/sync'){
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);
  const {scope,operations}=validateReaderSync(await body(request,128*1024));data=await coordinator(env).readerStateAction(new Request(request.url,{headers:request.headers}),scope,operations);
 }else{
  if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);
  const allowed=url.pathname==='/api/reader/recent'?['cursor','bookId']:['bookId','hash','cursor','knownVersion'];for(const key of url.searchParams.keys())if(!allowed.includes(key)||url.searchParams.getAll(key).length!==1)fail('INVALID_INPUT');
  const bookId=url.searchParams.get('bookId');if(url.pathname==='/api/reader/recent'&&bookId&&!/^[a-f0-9-]{36}$/.test(bookId))fail('INVALID_INPUT');const known=url.searchParams.get('knownVersion');if(known!==null&&(!/^\d{1,15}$/.test(known)||!Number.isSafeInteger(Number(known))||url.searchParams.has('cursor')))fail('INVALID_INPUT');
  data=url.pathname==='/api/reader/recent'?await readRecentReaderState(env.DB,actor.userId,url.searchParams.get('cursor'),bookId):await readReaderState(env.DB,actor.userId,validateReaderScope({bookId:url.searchParams.get('bookId'),hash:url.searchParams.get('hash')}),url.searchParams.get('cursor'),known===null?null:Number(known));
 }
 const response=json(data);response.headers.set('cache-control','private, no-store');return response;
}
