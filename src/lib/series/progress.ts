import {ApiError,identityVersion} from '../auth-client';
import {seriesApi} from './api';
import type {SeriesMediaKind,SeriesProgress} from './types';

type Pending=Pick<SeriesProgress,'position'|'complete'>;

export function seriesProgressWriter(chapter:string,kind:SeriesMediaKind,initial:SeriesProgress,onError:(error:unknown)=>void,onSaved:()=>void=()=>{}){
 const epoch=identityVersion();
 let retries=0;
 let current=initial,pending:Pending|null=null,sending:Pending|null=null,timer:ReturnType<typeof setTimeout>|null=null,conflict=false;
 function clearTimer(){if(timer!==null){clearTimeout(timer);timer=null;}}
 async function flush(){
  clearTimer();
  if(sending||conflict||!pending||identityVersion()!==epoch)return;
  const next=pending;
  pending=null;
  if(next.position===current.position&&next.complete===current.complete)return;
  sending=next;
  try{current=await seriesApi.progress(chapter,kind,{...next,revision:current.revision});}
  catch(error){
   conflict=error instanceof ApiError&&error.code==='REVISION_CONFLICT';
   pending=pending??next;
   if(epoch===identityVersion()&&!conflict&&(!(error instanceof ApiError)||error.retryable)&&retries<3){
    clearTimer();
    timer=setTimeout(()=>void flush(),1000*2**retries++);
    return;
   }
   if(epoch===identityVersion())onError(error);
   return;
  }finally{sending=null;}
  retries=0;
  if(epoch===identityVersion())onSaved();
  if(pending)void flush();
 }
 return {
  positionForPlayback(incoming:SeriesProgress){
   if(!sending&&!pending&&!conflict&&incoming.revision>current.revision)current=incoming;
   return pending??sending??current;
  },
  recover(incoming:SeriesProgress){
   if(!conflict||identityVersion()!==epoch||incoming.revision<=current.revision)return false;
   clearTimer();current=incoming;pending=null;conflict=false;
   return true;
  },
  get hasConflict(){return conflict;},
  update(position:number,complete:boolean,immediate=false){
   if(conflict||identityVersion()!==epoch)return;
   pending={position,complete};
   if(immediate)void flush();
   else if(timer===null)timer=setTimeout(()=>void flush(),12000);
  },
  flush:()=>void flush()
 };
}
