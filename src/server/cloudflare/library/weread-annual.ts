import {wereadEnabled} from '../../../lib/weread/config';
import type {Env} from '../env';
import {authRuntime,coordinator} from '../auth/auth';
import {assertOrigin,body} from '../security';
import {fail,json,errorResponse} from '../errors';
import {registered} from '../reader/reader-file-state';
import {loadWereadAnnual} from '../../../lib/weread/annual';
import {annualSnapshot,reportYear} from './reading-reports';
import {record,keys} from './validation';
export async function routeWereadAnnual(request:Request,env:Env):Promise<Response>{try{
 if(!['GET','POST','DELETE'].includes(request.method))fail('METHOD_NOT_ALLOWED',405);
 if(request.method!=='GET')assertOrigin(request,env);
 const actor=registered(await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers})));
 if(request.method==='GET')return json(await annualSnapshot(env.DB,actor.userId,reportYear(Number(new URL(request.url).searchParams.get('year')))));
 const input=record(await body(request,2048));
 keys(input,request.method==='DELETE'?['year','expectedRevision']:['year','apiKey','expectedRevision']);
 const year=reportYear(input.year),rpcRequest=new Request(request.url,{headers:request.headers});
 if(input.expectedRevision!==undefined&&(typeof input.expectedRevision!=='number'||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0))fail('INVALID_INPUT');
 if(request.method==='DELETE'){
  if(input.expectedRevision===undefined)fail('INVALID_INPUT');
  return json(await coordinator(env).libraryAction(rpcRequest,'annual.delete','',{year,expectedRevision:input.expectedRevision}));
 }
 if(!wereadEnabled(env))fail('DISABLED',503);
 if(typeof input.apiKey!=='string'||!/^wrk-\S+$/.test(input.apiKey.trim())||input.apiKey.length>1024)fail('INVALID_INPUT');
 const reserved=await coordinator(env).libraryAction(rpcRequest,'annual-reserve','',{year,expectedRevision:input.expectedRevision}) as {snapshotRevision:number;fetchGeneration:number};
 const report=await loadWereadAnnual(input.apiKey.trim(),year,{fetcher:fetch,signal:request.signal});
 return json(await coordinator(env).libraryAction(rpcRequest,'annual.save','',{year,report,expectedRevision:reserved.snapshotRevision,fetchGeneration:reserved.fetchGeneration,expectedUserId:actor.userId,expectedSessionId:actor.sessionId}));
 }catch(e){const code=e instanceof Error?e.message:'';if(['KEY_REJECTED','UPSTREAM_RATE_LIMITED','UPGRADE_REQUIRED','UPSTREAM_TIMEOUT','UPSTREAM_INVALID','RESPONSE_TOO_LARGE'].includes(code))return json({error:{code,message:code,retryable:!['KEY_REJECTED','UPGRADE_REQUIRED'].includes(code)}},code==='UPSTREAM_RATE_LIMITED'?429:code==='UPSTREAM_TIMEOUT'?504:502);return errorResponse(e);}}
