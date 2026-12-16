import {wereadEnabled} from '../../../lib/weread/config';
import {handleWereadPreview} from '../../../lib/weread/preview-handler';
import {loadWereadPreview} from '../../../lib/weread/client';
import {readLimitedJson} from '../../../lib/weread/client';
import type {Env} from '../env';
import type {Actor} from '../protocol';
import {authRuntime} from '../auth/auth';
import {createSyncPreview,commitWereadSync} from './weread-sync';
import {assertOrigin} from '../security';
import {fail,json,errorResponse} from '../errors';
export function handleWereadRequest(request:Request,env:Env,allowPreview:(actor:Actor)=>Promise<void>){
 return handleWereadPreview(request,{enabled:wereadEnabled(env),origin:env.APP_ORIGIN,resolveActor:r=>authRuntime(env).resolveActor(r),allowPreview,load:loadWereadPreview});
}
export async function handleWereadSyncRequest(request:Request,env:Env,reserve:(actor:Actor)=>Promise<void>,serialized:<T>(work:()=>Promise<T>)=>Promise<T>){
 try{
  assertOrigin(request,env);if(!wereadEnabled(env))fail('DISABLED',503);
  const sessionRequest=()=>new Request(request.url,{headers:request.headers});
  const actor=await authRuntime(env).resolveActor(sessionRequest());if(!actor)fail('UNAUTHENTICATED',401);if(actor.isAnonymous)fail('FORMAL_ACCOUNT_REQUIRED',403);
  const value=await readLimitedJson(new Response(request.body),45000);if(!value||typeof value!=='object'||Array.isArray(value))fail('INVALID_INPUT');
  if(new URL(request.url).pathname.endsWith('/commit')){
   if(Object.keys(value).some(k=>k!=='token')||typeof value.token!=='string')fail('INVALID_INPUT');
   return json(await serialized(async()=>{const current=await authRuntime(env).resolveActor(sessionRequest());if(!current||current.userId!==actor.userId||current.sessionId!==actor.sessionId)fail('UNAUTHENTICATED',401);return commitWereadSync(env.DB,current,env.AUTH_SECRET,value.token,Date.now());}));
  }
  if(Object.keys(value).some(k=>!['apiKey','externalIds','importTargets'].includes(k))||typeof value.apiKey!=='string'||!/^wrk-\S+$/.test(value.apiKey.trim())||value.apiKey.length>1024)fail('INVALID_INPUT');
  await reserve(actor);
  const preview=await createSyncPreview(env.DB,actor,env.AUTH_SECRET,value.apiKey.trim(),value.externalIds,Date.now(),{fetcher:fetch,signal:request.signal},value.importTargets);return json({preview});
 }catch(e){const code=e instanceof Error?e.message:'';if(['KEY_REJECTED','UPSTREAM_RATE_LIMITED','UPGRADE_REQUIRED','UPSTREAM_TIMEOUT','UPSTREAM_INVALID','RESPONSE_TOO_LARGE'].includes(code))return json({error:{code,message:code,retryable:!['KEY_REJECTED','UPGRADE_REQUIRED'].includes(code)}},code==='UPSTREAM_RATE_LIMITED'?429:code==='UPSTREAM_TIMEOUT'?504:502);return errorResponse(e);}
}
