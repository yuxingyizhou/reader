import {useEffect,useState} from 'react';
import type {PublicLibrary} from '@/lib/library/models';

type Patch=Record<string,string|number|null>;
type Topic={slug:string;revision?:number;q:string;indexes:number[]};
export type Navigate=(patch:Patch,push?:boolean,topic?:Topic|null)=>void;

function readRoute(){
 const params=new URLSearchParams(location.search);
 const topic=history.state?.readerTopic as Topic|undefined;
 return {params,topic,returnTo:!!history.state?.readerReturn};
}

export function useLibraryRoute(data:PublicLibrary|null){
 const [route,setRoute]=useState<ReturnType<typeof readRoute>>({params:new URLSearchParams(),topic:undefined,returnTo:false});
 useEffect(()=>{
  function restore(){
   const url=new URL(location.href),p=url.searchParams;
   if(!p.has('atlas')){
    let preference=null;
    try{preference=localStorage.getItem('reader:atlas');}catch{}
    const atlas=!['view','page','book','q','tab'].some(k=>p.has(k))&&(preference==='1'||(preference!=='0'&&!matchMedia('(max-width: 700px), (prefers-reduced-motion: reduce)').matches))&&!!window.WebGL2RenderingContext;
    p.set('atlas',atlas?'1':'0');
    history.replaceState({...history.state},'',url);
   }
   setRoute(readRoute());
  }
  restore();window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[]);
 const navigate:Navigate=(patch,push=true,topic)=>{
  const url=new URL(location.href),p=url.searchParams;
  for(const [key,value] of Object.entries(patch)){
   if(value===null||value==='')p.delete(key);else p.set(key,String(value));
  }
  const state={...history.state};
  if(topic!==undefined)state.readerTopic=topic;
  if(state.readerTopic?.q!==p.get('q'))delete state.readerTopic;
  if(!p.has('book'))delete state.readerReturn;
  else if(push&&patch.book)state.readerReturn=true;
  if(push&&url.href!==location.href)history.pushState(state,'',url);
  else history.replaceState(state,'',url);
  setRoute(readRoute());
 };
 const {params,topic}=route;
 const results=data?.recommendationEnabled&&topic&&topic.slug===params.get('slug')&&topic.q===params.get('q')&&topic.revision===data.publicationRevision&&Array.isArray(topic.indexes)
  ?topic.indexes.filter(Number.isInteger).map(i=>data.books[i]).filter(Boolean):null;
 return {...route,navigate,results};
}
