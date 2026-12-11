import {ApiError,identityVersion} from '../auth-client';
import {seriesApi} from './api';
import type {SeriesMediaKind,SeriesProgress} from './types';

type Pending=Pick<SeriesProgress,'position'|'complete'>;

export function seriesProgressWriter(chapter:string,kind:SeriesMediaKind,initial:SeriesProgress,onError:(error:unknown)=>void){
 const epoch=identityVersion();
 let current=initial,pending:Pending|null=null,timer:ReturnType<typeof setTimeout>|null=null,busy=false,conflict=false;
 function clearTimer(){if(timer!==null){clearTimeout(timer);timer=null;}}
 async function flush(){
  clearTimer();
  if(busy||conflict||!pending||identityVersion()!==epoch)return;
  const next=pending;
  pending=null;
  if(next.position===current.position&&next.complete===current.complete)return;
  busy=true;
  try{current=await seriesApi.progress(chapter,kind,{...next,revision:current.revision});}
  catch(error){
   conflict=error instanceof ApiError&&error.code==='REVISION_CONFLICT';
   pending=pending??next;
   if(epoch===identityVersion())onError(error);
   return;
  }finally{busy=false;}
  if(pending)void flush();
 }
 return {
  update(position:number,complete:boolean,immediate=false){
   if(conflict||identityVersion()!==epoch)return;
   pending={position,complete};
   if(immediate)void flush();
   else if(timer===null)timer=setTimeout(()=>void flush(),12000);
  },
  flush:()=>void flush()
 };
}
