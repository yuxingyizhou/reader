import type {Env} from '../env';
import {authRuntime,coordinator} from '../auth';
import {assertOrigin,body} from '../security';
import {fail,json,errorResponse} from '../errors';
import {loadWereadAnnual} from '../../../lib/weread/annual';
export async function routeWereadAnnual(request:Request,env:Env):Promise<Response>{try{
 if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);
 if(env.WEREAD_IMPORT_ENABLED!=='true')fail('DISABLED',503);
 const actor=await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}));if(!actor)fail('UNAUTHENTICATED',401);if(actor.isAnonymous)fail('FORMAL_ACCOUNT_REQUIRED',403);
 const input=await body<{apiKey?:unknown;year?:unknown}>(request,2048);
 if(!input||Object.keys(input).some(k=>!['apiKey','year'].includes(k))||typeof input.apiKey!=='string'||!/^wrk-\S+$/.test(input.apiKey.trim())||input.apiKey.length>1024||typeof input.year!=='number'||!Number.isInteger(input.year)||input.year<2000||input.year>new Date().getUTCFullYear())fail('INVALID_INPUT');
 await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'annual-reserve','',{});
 const report=await loadWereadAnnual(input.apiKey.trim(),input.year,{fetcher:fetch,signal:request.signal});
 const current=await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}));if(!current||current.userId!==actor.userId||current.sessionId!==actor.sessionId)fail('UNAUTHENTICATED',401);
 return json({report});
 }catch(e){const code=e instanceof Error?e.message:'';if(['KEY_REJECTED','UPSTREAM_RATE_LIMITED','UPGRADE_REQUIRED','UPSTREAM_TIMEOUT','UPSTREAM_INVALID','RESPONSE_TOO_LARGE'].includes(code))return json({error:{code,message:code,retryable:!['KEY_REJECTED','UPGRADE_REQUIRED'].includes(code)}},code==='UPSTREAM_RATE_LIMITED'?429:code==='UPSTREAM_TIMEOUT'?504:502);return errorResponse(e);}}
