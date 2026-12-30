'use client';
import {createContext,useContext,useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {getSession,identityVersion,subscribeIdentity,subscribeIdentityInvalidation} from '@/lib/auth-client';
import {musicApi,musicError} from '@/lib/music/api';
import {MusicPlayer,emptyPlayer} from '@/lib/music/player';
import {subscribeAudioFocus} from '@/lib/music/audio-focus';
import type {MusicConnection,MusicTrack} from '@/lib/music/types';
import MusicDock from './MusicDock';
import MusicPanel from './MusicPanel';
import {readMusic,saveMusic,defaults,type Source} from '@/lib/music/memory';
import type {Quality} from '@/lib/music/quality';
type Context=ReturnType<typeof useStateContext>;
const MusicContext=createContext<Context|null>(null);
function useStateContext(){
 const [options,setOptions]=useState(defaults),prefs=useRef(defaults);
 const owner=useRef(''),scope=useRef<{key:string;binding:string}|null>(null);
 function persist(){
  if(scope.current&&player.current)saveMusic(scope.current.key,scope.current.binding,prefs.current,player.current.state)
 }
 function configure(change:Partial<typeof defaults>){
  prefs.current={...prefs.current,...change};setOptions(prefs.current);persist()
 }
 function detach(){
  scope.current=null;owner.current='';prefs.current=defaults;setOptions(defaults);clear();
  player.current?.setVolume(.5);player.current?.setMode('order');player.current?.setQuality('auto')
 }
 function connect(c:MusicConnection){
  setConnection(c)
  if(!owner.current||!c.connected||!c.enabled||c.requiresLogin||!c.binding){
   if(scope.current){scope.current=null;clear()}
   return
  }
  const key='reader-music-v1:'+owner.current,binding=c.binding;
  if(scope.current?.key===key&&scope.current.binding===binding)return;
  scope.current=null;
  const last=readMusic(key,binding),instance=player.current!;
  instance.clear();instance.setVolume(last.volume);instance.setMode(last.mode);instance.setQuality(last.quality);
  prefs.current=last.options;setOptions(last.options);
  if(last.session){const {current,queue,seconds,source}=last.session;instance.restore(current,queue,seconds,source)}
  scope.current={key,binding}
 }
 const audio=useRef<HTMLAudioElement>(null),player=useRef<MusicPlayer|null>(null),[state,setState]=useState(emptyPlayer),[connection,setConnection]=useState<MusicConnection>({enabled:false,connected:false,requiresLogin:true}),[open,setOpen]=useState(false),[error,setError]=useState(''),[epoch,setEpoch]=useState(0);
 const sequence=useRef(0),request=useRef<AbortController|null>(null),expiry=useRef<ReturnType<typeof setTimeout>|null>(null);
 async function refresh(){const ticket=++sequence.current,identity=identityVersion();request.current?.abort();const signal=(request.current=new AbortController()).signal;try{const c=await musicApi.connection(signal);if(ticket===sequence.current&&identity===identityVersion())connect(c);}catch(e){if(!signal.aborted&&ticket===sequence.current)setError(musicError(e));}}
 function clear(){sequence.current++;request.current?.abort();player.current?.clear();setError('');setEpoch(x=>x+1);}
 function watchSession(session:Awaited<ReturnType<typeof getSession>>){owner.current=session?.user.id||'';if(expiry.current)clearTimeout(expiry.current);expiry.current=null;if(session){const delay=Date.parse(session.expiresAt)-Date.now();expiry.current=setTimeout(()=>{detach();setConnection({enabled:false,connected:false,requiresLogin:true});},Math.max(0,Math.min(2147483647,delay)));}}
 useEffect(()=>{const instance=new MusicPlayer(audio.current!,musicApi.playback,identityVersion);player.current=instance;let savedSecond=-1;
 const sub=instance.subscribe(next=>{
   setState(next);
   const second=Math.floor(next.currentTime);
   if(!next.playing||second!==savedSecond){persist();savedSecond=second}
 }),focus=subscribeAudioFocus(source=>{if(source!=='music')instance.pause();});let live=true;const initial=identityVersion();void getSession().then(session=>{if(live&&initial===identityVersion()){watchSession(session);void refresh();}}).catch(()=>{});const invalidation=subscribeIdentityInvalidation(()=>{detach();setConnection({enabled:false,connected:false,requiresLogin:true});});const identity=subscribeIdentity(session=>{detach();watchSession(session);setConnection({enabled:false,connected:false,requiresLogin:true});void refresh();});return()=>{live=false;sequence.current++;request.current?.abort();identity();invalidation();if(expiry.current)clearTimeout(expiry.current);focus();sub();persist();instance.dispose();player.current=null;};},[]);
 async function disconnect(){clear();scope.current=null;setConnection(c=>({...c,connected:false}));try{await musicApi.disconnect();}catch(e){setError(musicError(e));}}
 return {...state,...options,configure,setQuality:(q:Quality)=>player.current?.setQuality(q),connection,error:error||(state.error?musicError(new Error(state.error)):''),epoch,open,setOpen,refresh,disconnect,audio,clear,play:(track:MusicTrack,queue?:MusicTrack[],source?:Source)=>player.current?.play(track,queue,source),pause:()=>player.current?.pause(),resume:()=>player.current?.resume(),next:()=>player.current?.next(),previous:()=>player.current?.previous(),seek:(s:number)=>player.current?.seek(s),setVolume:(n:number)=>player.current?.setVolume(n),setMode:(mode:'order'|'single')=>player.current?.setMode(mode)};
}
export function useMusic(){const value=useContext(MusicContext);if(!value)throw Error('MUSIC_PROVIDER_REQUIRED');return value;}
export default function MusicProvider({children}:{children:ReactNode}){const value=useStateContext();return <MusicContext.Provider value={value}>{children}<audio ref={value.audio} data-music-audio="true" preload="none"/><MusicDock/>{value.open&&<MusicPanel key={value.epoch}/>}</MusicContext.Provider>;}
