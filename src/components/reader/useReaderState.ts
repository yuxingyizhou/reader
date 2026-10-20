'use client';
import {useEffect,useRef,useState,type RefObject} from 'react';
import {createReaderSyncController,type ReaderSyncController,type ReaderSyncSnapshot} from '@/lib/reader/sync-controller';
import {emptyReaderState,readerScopeKey} from '@/lib/reader/state-store';
import type {ReaderAccountScope,ReaderPoint} from '@/lib/reader/state-types';
import type {ReaderFile} from '@/lib/reader/types';
import type {ReaderInteraction} from '@/lib/reader/interaction';
export function useReaderState(options:{scope:ReaderAccountScope;registered:boolean;file:ReaderFile|null;interaction:ReaderInteraction;root:RefObject<HTMLElement|null>;currentPosition:()=>ReaderPoint|null}){
 const current=useRef(options);current.current=options;const key=options.file?readerScopeKey(options.scope):'',opened=useRef('');
 const [view,setView]=useState<{key:string;ready:boolean;initialCfi?:string;snapshot:ReaderSyncSnapshot}>({key:'',ready:false,snapshot:{state:emptyReaderState(),status:'local',resume:null}}),controller=useRef<ReaderSyncController|null>(null);
 useEffect(()=>{
  if(!key){controller.current=null;setView({key:'',ready:false,snapshot:{state:emptyReaderState(),status:'local',resume:null}});return;}
  let live=true,visible=true;const point=current.current.currentPosition(),wasOpen=opened.current===key&&!!point,instance=createReaderSyncController({scope:current.current.scope,registered:current.current.registered,initiallyExposed:wasOpen,initialPoint:point,onChange:snapshot=>{if(live)setView(old=>({...old,key,snapshot}));}});controller.current=instance;
  setView(old=>old.key===key?old:{key,ready:false,snapshot:{state:emptyReaderState(),status:'local',resume:null}});
  void instance.open().then(({initial})=>{if(live){opened.current=key;setView(old=>({...old,key,ready:true,...(!wasOpen?{initialCfi:initial?.cfi}:{})}));}}).catch(()=>{if(live)setView(old=>({...old,key,ready:true,snapshot:{...old.snapshot,status:'error'}}));});
  const changed=()=>instance.setVisible(visible&&!document.hidden),observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);changed();});if(current.current.root.current)observer?.observe(current.current.root.current);
  document.addEventListener('visibilitychange',changed);
  return()=>{live=false;observer?.disconnect();document.removeEventListener('visibilitychange',changed);instance.dispose();if(controller.current===instance)controller.current=null;};
 },[key,options.registered]);
 const matching=view.key===key;return {ready:matching&&view.ready,initialCfi:matching?view.initialCfi:undefined,state:matching?view.snapshot.state:emptyReaderState(),status:matching?view.snapshot.status:'local' as const,resume:matching?view.snapshot.resume:null,controller:controller.current};
}
