'use client';
import {useEffect,useState} from 'react';

type State='ready'|'pending'|'retrying'|'failed'|'missing';
type Task={id:string;resolve:(state:State)=>void};
const batches=new Map<string,Task[]>();
function check(endpoint:string,id:string){
 return new Promise<State>(resolve=>{
  const tasks=batches.get(endpoint);
  if(tasks){tasks.push({id,resolve});return;}
  const batch=[{id,resolve}];
  batches.set(endpoint,batch);
  setTimeout(()=>{
   batches.delete(endpoint);
   while(batch.length)void poll(endpoint,batch.splice(0,40));
  },100);
 });
}
async function poll(endpoint:string,batch:Task[]){
 const query=new URLSearchParams();
 for(const task of batch)query.append('id',task.id);
 let result:State[]=[];
 try{
  const r=await fetch(endpoint+'?'+query,{credentials:endpoint.startsWith('/api/public/')?'omit':'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(r.ok){const data=await r.json();if(Array.isArray(data))result=data;}
  else if([401,403,404].includes(r.status))result=batch.map(()=>'missing');
 }catch{/* Retry transient connection failures. */}
 batch.forEach((task,i)=>task.resolve(result[i]||'retrying'));
}

export function useCover(url:string|null|undefined,small:boolean){
 const local=url?.match(/^\/api\/book-covers\/entries\/([^?]+)\?v=\d+$/);
 const shared=url?.match(/^(\/api\/public\/library\/[a-f0-9-]+)\/covers\/(\d+)$/);
 const endpoint=local?'/api/book-covers/states':shared?shared[1]+'/cover-states':'';
 const id=local?local[1]:shared?.[2];
 const src=url&&small&&endpoint?url+(local?'&':'?')+'size=M':url;
 const [failure,setFailure]=useState<{src:string;state:State;attempt:number;checks:number}>();
 const current=failure?.src===src?failure:undefined;
 const state=current?.state;
 useEffect(()=>{
  if(!current||!id||!endpoint||state==='ready'||state==='missing'||state==='failed')return;
  let live=true,timer:ReturnType<typeof setTimeout>;
  async function refresh(){
   const next=await check(endpoint,id!);
   if(!live)return;
   setFailure({...current!,state:next==='retrying'&&current!.checks>=5?'failed':next,checks:current!.checks+1});
  }
  timer=setTimeout(refresh,state==='retrying'?12000:Math.min(8000,800*2**current.checks));
  return()=>{live=false;clearTimeout(timer);};
 },[current,endpoint,id,state]);
 useEffect(()=>{
  if(state!=='failed')return;
  const retry=()=>setFailure(undefined);
  window.addEventListener('online',retry);
  return ()=>window.removeEventListener('online',retry);
 },[state]);
 const attempt=current?.attempt??0;
 const visible=!state||state==='ready';
 return {src:visible?src:null,attempt,
  label:state==='pending'?'封面准备中':state==='retrying'||state==='failed'?'封面暂不可用':'',
  onError:()=>{if(src)setFailure({src,state:endpoint&&attempt<3?'pending':'failed',attempt:attempt+1,checks:0});},
  onLoad:()=>setFailure(undefined)};
}
