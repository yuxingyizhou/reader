"use client";
import {useState,useEffect,useRef,useCallback} from 'react';
import {configured,getClient,initialize,readingApi,tabId,roomChannel,pageTurn,resetIdentity} from './supabase';
import {ReadingController,type ReadingValue} from './reading-controller';
import {friendlyError} from './format';
import {turnSound} from './audio';
import type {Bootstrap,Room,Summary} from './types';
const denied=(e:unknown)=>/UNAUTHENTICATED|FORBIDDEN|INVITE_INVALID/.test(String(e));
export function useReading(){
 const [identity,setIdentity]=useState<Bootstrap|null>(null),[rooms,setRooms]=useState<Room[]>([]),[myRooms,setMyRooms]=useState<Room[]>([]),[summary,setSummary]=useState<Summary|null>(null);
 const [reading,setReading]=useState<ReadingValue|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[takeover,setTakeover]=useState<{id:string;invite?:string}|null>(null);
 const controller=useRef<ReadingController|null>(null),channel=useRef<ReturnType<typeof roomChannel>|null>(null),activity=useRef(0),acknowledgedActivity=useRef(0),sound=useRef(false);
 const mounted=useRef(true),generation=useRef(0),identityEpoch=useRef(0),reloadVersion=useRef(0),openVersion=useRef(0),authUser=useRef<string|null>(null),hasIdentity=useRef(false),lastTurn=useRef(0);
 const clearReading=useCallback(()=>{generation.current++;openVersion.current++;controller.current?.dispose();controller.current=null;channel.current?.close();channel.current=null;setReading(null);sessionStorage.removeItem('active-reading-room');},[]);
 const reload=useCallback(async()=>{if(!configured())return;const epoch=identityEpoch.current,ticket=++reloadVersion.current;const b=await initialize();const[list,mine,s]=await Promise.all([readingApi.list(),readingApi.mine(),readingApi.summary()]);if(!mounted.current||epoch!==identityEpoch.current||ticket!==reloadVersion.current)return;hasIdentity.current=true;authUser.current=b.profile.id;setIdentity(b);setRooms(list);setMyRooms(mine);setSummary(s);return b;},[]);
 const open=useCallback(async(id:string,invite?:string,force=false)=>{
  if(!configured()){setError('阅读服务尚未连接');return;}const epoch=identityEpoch.current,ticket=++openVersion.current;const valid=()=>mounted.current&&epoch===identityEpoch.current&&ticket===openVersion.current;setBusy(true);setError(null);
  try{const b=await initialize();if(!valid())return;setIdentity(b);const clientId=await tabId();if(!valid())return;const snapshot=await readingApi.join(id,clientId,invite,force);
   if(!valid())return;controller.current?.dispose();channel.current?.close();const token=++generation.current;
   const c=new ReadingController(readingApi,snapshot);controller.current=c;c.subscribe(v=>{if(mounted.current&&generation.current===token){if(v.error&&denied(v.error)){clearReading();setError(friendlyError(v.error));}else setReading({...v});}});
   activity.current=acknowledgedActivity.current=0;sessionStorage.setItem('active-reading-room',JSON.stringify({id,invite}));setTakeover(null);
   let refreshBusy=false;
   channel.current=roomChannel(id,()=>{if(refreshBusy)return;refreshBusy=true;void readingApi.snapshot(id,invite).then(s=>{if(generation.current===token)c.resync(s);}).catch(e=>{if(generation.current!==token)return;if(denied(e)){clearReading();setError(friendlyError(e));}else c.setConnection('offline');}).finally(()=>refreshBusy=false);},()=>{if(sound.current&&Date.now()-lastTurn.current>3000){lastTurn.current=Date.now();void turnSound();}},status=>{if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)&&generation.current===token)c.setConnection('offline');});
  }catch(e){if(!valid())return;if(String(e).includes('ACTIVE_VISIT_EXISTS'))setTakeover({id,invite});else{if(denied(e))sessionStorage.removeItem('active-reading-room');setError(friendlyError(e));}}finally{if(valid())setBusy(false);}
 },[clearReading]);
 useEffect(()=>{mounted.current=true;let cancelled=false;let authTimer:ReturnType<typeof setTimeout>|null=null;
  const subscription=configured()?getClient().auth.onAuthStateChange((_event,session)=>{
   const next=session?.user.id||null;if(next===authUser.current)return;
   const changed=authUser.current!==null||hasIdentity.current;authUser.current=next;if(!changed)return;
   identityEpoch.current++;reloadVersion.current++;hasIdentity.current=false;resetIdentity();clearReading();setIdentity(null);setRooms([]);setMyRooms([]);setSummary(null);setTakeover(null);setBusy(false);
   if(authTimer)clearTimeout(authTimer);authTimer=setTimeout(()=>{if(!cancelled)void reload().catch(e=>{if(!cancelled)setError(friendlyError(e));});},0);
  }).data.subscription:null;
  if(configured())void reload().then(b=>{if(cancelled||!b)return;const q=new URLSearchParams(location.search),invite=q.get('invite')||undefined,room=q.get('room');if(room){void open(room,invite);return;}const saved=sessionStorage.getItem('active-reading-room');if(saved){try{const {id,invite}=JSON.parse(saved);void open(id,invite);}catch{sessionStorage.removeItem('active-reading-room');}}}).catch(e=>{if(!cancelled)setError(friendlyError(e));});
  return()=>{cancelled=true;mounted.current=false;subscription?.unsubscribe();if(authTimer)clearTimeout(authTimer);generation.current++;openVersion.current++;controller.current?.dispose();controller.current=null;channel.current?.close();channel.current=null;};
 },[reload,open,clearReading]);
 const send=useCallback(async(action:Parameters<ReadingController['send']>[0],seat?:number)=>{const c=controller.current;if(!c)throw new Error('VISIT_ENDED');const epoch=identityEpoch.current,captured=activity.current;try{await c.send(action,seat,captured>acknowledgedActivity.current);if(epoch!==identityEpoch.current)throw new Error('UNAUTHENTICATED');acknowledgedActivity.current=Math.max(acknowledgedActivity.current,captured);}catch(e){if(epoch===identityEpoch.current)setError(friendlyError(e));throw e;}},[]);
 const visitId=reading?.snapshot?.visit?.id;
 useEffect(()=>{if(!visitId)return;
  let blurTimer:ReturnType<typeof setTimeout>|null=null;
  const quiet=(a:'rest'|'resume')=>{const current=controller.current?.value.snapshot?.visit;if(!current||current.state==='prompt')return;if((a==='rest'&&current.state==='reading')||(a==='resume'&&current.state==='resting'))void send(a).catch(()=>{});};
  const visibility=()=>quiet(document.hidden?'rest':'resume');const blur=()=>{blurTimer=setTimeout(()=>quiet('rest'),15000);};const focus=()=>{if(blurTimer)clearTimeout(blurTimer);if(!document.hidden)quiet('resume');};const input=()=>{activity.current++;};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('blur',blur);window.addEventListener('focus',focus);window.addEventListener('pointerdown',input);window.addEventListener('keydown',input);
  const timer=setInterval(()=>{if(controller.current?.value.snapshot?.visit)void send('heartbeat').catch(()=>{});},15000);
  const online=()=>{void controller.current?.retry().catch(()=>{});};window.addEventListener('online',online);
  const turns=setInterval(()=>{const c=controller.current;if(sound.current&&c?.value.connection==='connected'&&c.value.snapshot?.visit?.state==='reading'&&channel.current){const v=c.value.snapshot.visit;void pageTurn(v.id,v.epoch).catch(()=>{});void turnSound();}},45000);
  if(document.hidden)quiet('rest');
  return()=>{clearInterval(timer);clearInterval(turns);if(blurTimer)clearTimeout(blurTimer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('blur',blur);window.removeEventListener('focus',focus);window.removeEventListener('pointerdown',input);window.removeEventListener('keydown',input);window.removeEventListener('online',online);};
 },[visitId,send]);
 async function leave(){setBusy(true);try{await send('leave');const seconds=controller.current?.value.snapshot?.visitSeconds||0;clearReading();await reload();return seconds;}finally{setBusy(false);}}
 async function create(name:string,visibility:'public'|'invite'){setBusy(true);try{await initialize();const room=await readingApi.create(name,visibility);await reload();return room;}catch(e){setError(friendlyError(e));}finally{setBusy(false);}}
 async function updateProfile(nickname:string,avatar:string){const epoch=identityEpoch.current;const profile=await readingApi.profile(nickname,avatar);if(epoch!==identityEpoch.current)return;setIdentity(v=>v?{...v,profile}:v);resetIdentity();await reload();}
 return {identity,rooms,myRooms,summary,reading,busy,error,setError,takeover,setTakeover,open,send,leave,reload,create,updateProfile,clearReading,setPageSound:(enabled:boolean)=>sound.current=enabled};
}
