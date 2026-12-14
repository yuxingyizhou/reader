import type {Env} from '../env';
import {authRuntime} from '../auth/auth';
import {body,assertOrigin} from '../security';
import {fail,json} from '../errors';
import {registered} from '../reader/reader-file-state';
import {removeSeries,importSeries,listSeries,previewSeries,saveSeriesProgress,seriesCredentials,seriesDetail,seriesMedia} from './catalog';
import {openList,openListOrigins,seriesFolder} from './openlist';

async function input(request:Request,max?:number){
 const data=await body<Record<string,unknown>>(request,max);
 if(!data||typeof data!=='object'||Array.isArray(data))fail('INVALID_INPUT');
 return data;
}

export async function routeSeries(request:Request,env:Env){
 const actor=registered(await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers})));
 const path=new URL(request.url).pathname;
 const method=request.method;
 const chapter=/^\/api\/series\/chapters\/([a-f0-9]{32})\/(progress|media\/(pdf|audio))$/.exec(path);
 if(chapter){
  const [,id,action,kind]=chapter;
  if(kind==='pdf'||kind==='audio'){
   if(method!=='GET'&&method!=='HEAD')fail('METHOD_NOT_ALLOWED',405);
   return seriesMedia(env,actor.userId,id,kind,request);
  }
  if(action==='progress'&&method==='PUT'){
   assertOrigin(request,env);
   return json(await saveSeriesProgress(env,actor,id,await input(request,2048)));
  }
  fail('METHOD_NOT_ALLOWED',405);
 }
 if(path==='/api/series'&&method==='GET')return json({items:await listSeries(env,actor.userId),canImport:openListOrigins(env).length>0});
 const series=/^\/api\/series\/([a-f0-9]{32})(\/scan)?$/.exec(path);
 if(series&&!series[2]&&method==='GET')return json(await seriesDetail(env,actor.userId,series[1]));
 if(series&&!series[2]&&method==='DELETE'){
  assertOrigin(request,env);
  return json(await removeSeries(env,actor,series[1],await input(request,1024)));
 }
 if(method!=='POST')fail('METHOD_NOT_ALLOWED',405);
 assertOrigin(request,env);
 if(series?.[2])return json(await previewSeries(env,actor,series[1],null,request.signal));
 if(path==='/api/series/browse'||path==='/api/series/preview'){
  const data=await input(request,8192),source=seriesCredentials(env,data),folder=seriesFolder(data.folder);
  if(path==='/api/series/browse'){
   const listing=await openList(env,source.origin,source).list(folder,request.signal);
   return json({folders:listing.folders,mediaCount:listing.files.length});
  }
  return json(await previewSeries(env,actor,source,folder,request.signal));
 }
 if(path==='/api/series/import')return json(await importSeries(env,actor,await input(request,400000)));
 fail('NOT_FOUND',404);
}
