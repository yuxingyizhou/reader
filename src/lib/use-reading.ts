"use client";
import {useState,useEffect,useRef,useCallback} from 'react';
import {configured,initialize,readingApi,tabId,roomChannel,pageTurn,resetIdentity} from './api';
import {subscribeIdentity} from './auth-client';
import {ReadingController,type ReadingValue} from './reading-controller';
import {friendlyError} from './format';
import {turnSound} from './audio';
import {bookError} from './books';
import {shelfApi} from './bookshelf/api';
import {createReaderActivityScope} from './reader/reader-activity';
import type {Bootstrap,Room,Summary,Visit} from './types';
const denied=(e:unknown)=>/UNAUTHENTICATED|FORBIDDEN|INVITE_INVALID/.test(String(e));
export function useReading(options:{restore?:boolean}={}){
 const restore=options.restore!==false;
 const [identity,setIdentity]=useState<Bootstrap|null>(null),[rooms,setRooms]=useState<Room[]>([]),[myRooms,setMyRooms]=useState<Room[]>([]),[summary,setSummary]=useState<Summary|null>(null);
 const [reading,setReading]=useState<ReadingValue|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[takeover,setTakeover]=useState<{id:string;invite?:string}|null>(null);
 const [bookRequest,setBookRequest]=useState<{id:string;invite?:string}|null>(null);const writingNote=useRef(false),lastVisit=useRef<Visit|null>(null);
 const controller=useRef<ReadingController|null>(null),channel=useRef<ReturnType<typeof roomChannel>|null>(null),activity=useRef(0),acknowledgedActivity=useRef(0),sound=useRef(false);
 const manualPause=useRef(false);
 const readerScope=useRef<ReturnType<typeof createReaderActivityScope>|null>(null);
 const registerReaderDocument=useCallback((doc:Document)=>readerScope.current?.registerDocument(doc)||(()=>{}),[]);
 const mounted=useRef(true),generation=useRef(0),identityEpoch=useRef(0),reloadVersion=useRef(0),openVersion=useRef(0),authUser=useRef<string|null>(null),hasIdentity=useRef(false),lastTurn=useRef(0);
 const clearReading=useCallback(()=>{readerScope.current?.dispose();readerScope.current=null;generation.current++;openVersion.current++;controller.current?.dispose();controller.current=null;channel.current?.close();channel.current=null;lastVisit.current=null;writingNote.current=false;manualPause.current=false;setReading(null);sessionStorage.removeItem('active-reading-room');},[]);
 const reload=useCallback(async()=>{if(!configured())return;const epoch=identityEpoch.current,ticket=++reloadVersion.current;const b=await initialize();const[list,mine,s]=await Promise.all([readingApi.list(),readingApi.mine(),readingApi.summary()]);if(!mounted.current||epoch!==identityEpoch.current||ticket!==reloadVersion.current)return;hasIdentity.current=true;authUser.current=b.profile.id;setIdentity(b);setRooms(list);setMyRooms(mine);setSummary(s);return b;},[]);
 const open=useCallback(async(id:string,invite?:string,force=false,bookId?:string,resumeOnly=false)=>{
  if(!configured()){setError('阅读服务尚未连接');return;}const epoch=identityEpoch.current,ticket=++openVersion.current;const valid=()=>mounted.current&&epoch===identityEpoch.current&&ticket===openVersion.current;setBusy(true);setError(null);
  try{const b=await initialize();if(!valid())return;setIdentity(b);const clientId=await tabId();if(!valid())return;const snapshot=await readingApi.join(id,clientId,invite,force,bookId);
   if(!valid())return;controller.current?.dispose();channel.current?.close();const token=++generation.current;
   lastVisit.current=snapshot.visit;manualPause.current=snapshot.visit?.state==='resting';const c=new ReadingController({command:async(...args)=>{const s=await readingApi.command(...args);return {...s,book:s.visit?snapshot.book:null};}},snapshot);controller.current=c;c.subscribe(v=>{if(mounted.current&&generation.current===token){if(v.snapshot?.visit)lastVisit.current=v.snapshot.visit;if(v.error&&denied(v.error)){clearReading();setError(friendlyError(v.error));}else setReading({...v});}});
   activity.current=acknowledgedActivity.current=0;sessionStorage.setItem('active-reading-room',JSON.stringify({id,invite}));setTakeover(null);
   let refreshBusy=false;
   channel.current=roomChannel(id,()=>{if(refreshBusy)return;refreshBusy=true;void readingApi.snapshot(id,invite).then(s=>{if(generation.current===token)c.resync(s);}).catch(e=>{if(generation.current!==token)return;if(denied(e)){clearReading();setError(friendlyError(e));}else c.setConnection('offline');}).finally(()=>refreshBusy=false);},()=>{if(sound.current&&Date.now()-lastTurn.current>3000){lastTurn.current=Date.now();void turnSound().catch(()=>{sound.current=false;});}},status=>{if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)&&generation.current===token)c.setConnection('offline');});
   return snapshot;
  }catch(e){if(!valid())return;if(String(e).includes('BOOK_REQUIRED')){if(resumeOnly)sessionStorage.removeItem('active-reading-room');else setBookRequest({id,invite});}else if(String(e).includes('ACTIVE_VISIT_EXISTS'))setTakeover({id,invite});else{if(denied(e))sessionStorage.removeItem('active-reading-room');setError(/BOOK_|PGRST202/.test(String(e))?bookError(e):friendlyError(e));}}finally{if(valid())setBusy(false);}
 },[clearReading]);
 useEffect(()=>{mounted.current=true;let cancelled=false;let authTimer:ReturnType<typeof setTimeout>|null=null;
  const subscription=configured()?subscribeIdentity(session=>{
   const next=session?.user.id||null;if(next===authUser.current)return;
   const changed=authUser.current!==null||hasIdentity.current;authUser.current=next;if(!changed)return;
   identityEpoch.current++;reloadVersion.current++;hasIdentity.current=false;resetIdentity();clearReading();setIdentity(null);setRooms([]);setMyRooms([]);setSummary(null);setTakeover(null);setBookRequest(null);setBusy(false);setError(null);
   if(authTimer)clearTimeout(authTimer);authTimer=setTimeout(()=>{if(!cancelled)void reload().catch(e=>{if(!cancelled)setError(friendlyError(e));});},0);
  }):null;
  const startupIdentity=identityEpoch.current,startupOpen=openVersion.current;
  const startupValid=()=>!cancelled&&startupIdentity===identityEpoch.current&&startupOpen===openVersion.current;
  if(configured())void reload().then(async b=>{
   if(!startupValid()||!b||!restore)return;
   const q=new URLSearchParams(location.search),invite=q.get('invite')||undefined,room=q.get('room');
   const saved=sessionStorage.getItem('active-reading-room');
   let entry:{id?:string;invite?:string}|null=null;
   try{entry=JSON.parse(saved||'null');}catch{sessionStorage.removeItem('active-reading-room');}
   // Fresh invitations only preview. A saved own visit is restored first so a
   // refresh keeps its seat, and another invitation uses the normal exit guard.
   if(room&&!entry?.id){setBookRequest({id:room,invite});return;}
   if(!saved&&!q.has('shelf'))return;
   const context=await shelfApi.readingContext();
   // Manual open/clear or account changes supersede this delayed startup lookup.
   if(!startupValid())return;
   if(!context){sessionStorage.removeItem('active-reading-room');if(room)setBookRequest({id:room,invite});return;}
   if(q.has('shelf')||entry?.id===context.roomId){
    const restored=await open(context.roomId,room===context.roomId?invite||entry?.invite:entry?.invite,false,undefined,true);
    if(room&&room!==context.roomId&&restored?.visit&&!cancelled&&startupIdentity===identityEpoch.current&&openVersion.current===startupOpen+1)setBookRequest({id:room,invite});
   }else{sessionStorage.removeItem('active-reading-room');if(room)setBookRequest({id:room,invite});}
  }).catch(e=>{if(startupValid())setError(friendlyError(e));});
  return()=>{cancelled=true;mounted.current=false;subscription?.();if(authTimer)clearTimeout(authTimer);generation.current++;openVersion.current++;controller.current?.dispose();controller.current=null;channel.current?.close();channel.current=null;};
 },[reload,open,clearReading,restore]);
 const send=useCallback(async(action:Parameters<ReadingController['send']>[0],seat?:number,note?:string,automatic=false)=>{if(!automatic){if(action==='rest')manualPause.current=true;if(action==='resume'||action==='confirm')manualPause.current=false;}const c=controller.current;if(!c)throw new Error('VISIT_ENDED');const epoch=identityEpoch.current,captured=activity.current;try{await c.send(action,seat,captured>acknowledgedActivity.current,note);if(epoch!==identityEpoch.current)throw new Error('UNAUTHENTICATED');acknowledgedActivity.current=Math.max(acknowledgedActivity.current,captured);}catch(e){if(epoch===identityEpoch.current)setError(note!==undefined?bookError(e):friendlyError(e));throw e;}},[]);
 const visitId=reading?.snapshot?.visit?.id;
 useEffect(()=>{if(!visitId)return;
  let blurTimer:ReturnType<typeof setTimeout>|null=null;
  const quiet=(a:'rest'|'resume')=>{const current=controller.current?.value.snapshot?.visit;if(!current||current.state==='prompt'||(a==='resume'&&(writingNote.current||manualPause.current)))return;if((a==='rest'&&current.state==='reading')||(a==='resume'&&current.state==='resting'))void send(a,undefined,undefined,true).catch(()=>{});};
  const visibility=()=>quiet(document.hidden?'rest':'resume');const blur=()=>{if(blurTimer)clearTimeout(blurTimer);blurTimer=setTimeout(()=>{if(document.hidden||(!document.hasFocus()&&!readerScope.current?.hasReaderFocus()))quiet('rest');},15000);};const focus=()=>{if(blurTimer)clearTimeout(blurTimer);if(!document.hidden)quiet('resume');};const input=(event:Event)=>{if(event.isTrusted)activity.current++;};
  const scope=createReaderActivityScope(()=>activity.current++,()=>{if(document.hasFocus()||scope.hasReaderFocus())focus();else blur();});readerScope.current=scope;
  document.addEventListener('visibilitychange',visibility);window.addEventListener('blur',blur);window.addEventListener('focus',focus);window.addEventListener('pointerdown',input);window.addEventListener('keydown',input);
  const timer=setInterval(()=>{if(controller.current?.value.snapshot?.visit)void send('heartbeat').catch(()=>{});},15000);
  const online=()=>{void controller.current?.retry().catch(()=>{});};window.addEventListener('online',online);
  const turns=setInterval(()=>{const c=controller.current;if(sound.current&&c?.value.connection==='connected'&&c.value.snapshot?.visit?.state==='reading'&&channel.current){const v=c.value.snapshot.visit;void pageTurn(v.id,v.epoch).catch(()=>{});void turnSound().catch(()=>{sound.current=false;});}},45000);
  if(document.hidden)quiet('rest');
  return()=>{scope.dispose();if(readerScope.current===scope)readerScope.current=null;clearInterval(timer);clearInterval(turns);if(blurTimer)clearTimeout(blurTimer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('blur',blur);window.removeEventListener('focus',focus);window.removeEventListener('pointerdown',input);window.removeEventListener('keydown',input);window.removeEventListener('online',online);};
 },[visitId,send]);
 async function leave(note:string){const epoch=identityEpoch.current;setBusy(true);try{let seconds=0;const c=controller.current;if(c?.value.snapshot?.visit){await send('leave',undefined,note);seconds=c.value.snapshot?.visitSeconds||0;}else{const v=lastVisit.current;if(!v)throw new Error('VISIT_ENDED');const ended=await readingApi.command(v.id,v.epoch,v.seq+1,'leave',undefined,false,note);seconds=ended.visitSeconds;}if(epoch!==identityEpoch.current)throw new Error('UNAUTHENTICATED');clearReading();await reload();if(epoch!==identityEpoch.current)throw new Error('UNAUTHENTICATED');return seconds;}catch(e){if(epoch===identityEpoch.current)setError(bookError(e));throw e;}finally{if(epoch===identityEpoch.current)setBusy(false);}}
 async function create(name:string,visibility:'public'|'invite',capacity:number){setBusy(true);try{await initialize();const room=await readingApi.create(name,visibility,capacity);await reload();return room;}catch(e){setError(friendlyError(e));}finally{setBusy(false);}}
 async function resizeRoom(capacity:number){
  const c=controller.current,s=c?.value.snapshot;if(!c||!s)throw new Error('VISIT_ENDED');
  const epoch=identityEpoch.current,token=generation.current;setBusy(true);
  try{
   await readingApi.room(s.room.id,s.room.visibility,s.room.name,capacity);
   const updated=await readingApi.snapshot(s.room.id);
   if(epoch!==identityEpoch.current||token!==generation.current)throw new Error('UNAUTHENTICATED');
   c.resync(updated);await reload();
  }finally{if(epoch===identityEpoch.current)setBusy(false);}
 }
 async function updateProfile(nickname:string,avatar:string){const epoch=identityEpoch.current;const profile=await readingApi.profile(nickname,avatar);if(epoch!==identityEpoch.current)return;setIdentity(v=>v?{...v,profile}:v);resetIdentity();await reload();const c=controller.current,s=c?.value.snapshot;if(c&&s){const updated=await readingApi.snapshot(s.room.id);if(epoch===identityEpoch.current&&c===controller.current)c.resync(updated);}}
 return {registerReaderDocument,identity,rooms,myRooms,summary,reading,busy,error,setError,takeover,setTakeover,bookRequest,setBookRequest,open,send,leave,reload,create,resizeRoom,updateProfile,clearReading,setWritingNote:(value:boolean)=>writingNote.current=value,setPageSound:(enabled:boolean)=>sound.current=enabled};
}
