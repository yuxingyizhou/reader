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
type Context=ReturnType<typeof useStateContext>;
const MusicContext=createContext<Context|null>(null);
function useStateContext(){
 const [lyricMode,setMode]=useState<'original'|'off'>('original');
 useEffect(()=>{try{const saved=localStorage.getItem('reader-lyric-mode');if(saved==='off')setMode(saved)}catch{}},[]);
 function setLyricMode(mode:typeof lyricMode){
  setMode(mode);
  try{localStorage.setItem('reader-lyric-mode',mode)}catch{}
 }
 const audio=useRef<HTMLAudioElement>(null),player=useRef<MusicPlayer|null>(null),[state,setState]=useState(emptyPlayer),[connection,setConnection]=useState<MusicConnection>({enabled:false,connected:false,requiresLogin:true}),[open,setOpen]=useState(false),[error,setError]=useState(''),[epoch,setEpoch]=useState(0);
 const sequence=useRef(0),request=useRef<AbortController|null>(null),expiry=useRef<ReturnType<typeof setTimeout>|null>(null);
 async function refresh(){const ticket=++sequence.current,identity=identityVersion();request.current?.abort();const signal=(request.current=new AbortController()).signal;try{const c=await musicApi.connection(signal);if(ticket===sequence.current&&identity===identityVersion())setConnection(c);}catch(e){if(!signal.aborted&&ticket===sequence.current)setError(musicError(e));}}
 function clear(){sequence.current++;request.current?.abort();player.current?.clear();setError('');setEpoch(x=>x+1);}
 function watchSession(session:Awaited<ReturnType<typeof getSession>>){if(expiry.current)clearTimeout(expiry.current);expiry.current=null;if(session){const delay=Date.parse(session.expiresAt)-Date.now();expiry.current=setTimeout(()=>{clear();setConnection({enabled:false,connected:false,requiresLogin:true});},Math.max(0,Math.min(2147483647,delay)));}}
 useEffect(()=>{const instance=new MusicPlayer(audio.current!,musicApi.playback,identityVersion);player.current=instance;const sub=instance.subscribe(setState),focus=subscribeAudioFocus(source=>{if(source!=='music')instance.pause();});let live=true;const initial=identityVersion();void getSession().then(session=>{if(live&&initial===identityVersion()){watchSession(session);void refresh();}}).catch(()=>{});const invalidation=subscribeIdentityInvalidation(()=>{clear();setConnection({enabled:false,connected:false,requiresLogin:true});});const identity=subscribeIdentity(session=>{watchSession(session);clear();setConnection({enabled:false,connected:false,requiresLogin:true});void refresh();});return()=>{live=false;sequence.current++;request.current?.abort();identity();invalidation();if(expiry.current)clearTimeout(expiry.current);focus();sub();instance.dispose();player.current=null;};},[]);
 async function disconnect(){clear();setConnection(c=>({...c,connected:false}));try{await musicApi.disconnect();}catch(e){setError(musicError(e));}}
 return {...state,lyricMode,setLyricMode,connection,error:error||(state.error?musicError(new Error(state.error)):''),epoch,open,setOpen,refresh,disconnect,audio,clear,play:(track:MusicTrack,queue?:MusicTrack[])=>player.current?.play(track,queue),pause:()=>player.current?.pause(),resume:()=>player.current?.resume(),next:()=>player.current?.next(),previous:()=>player.current?.previous(),seek:(s:number)=>player.current?.seek(s),setVolume:(n:number)=>player.current?.setVolume(n),setMode:(mode:'order'|'single')=>player.current?.setMode(mode)};
}
export function useMusic(){const value=useContext(MusicContext);if(!value)throw Error('MUSIC_PROVIDER_REQUIRED');return value;}
export default function MusicProvider({children}:{children:ReactNode}){const value=useStateContext();return <MusicContext.Provider value={value}>{children}<audio ref={value.audio} data-music-audio="true" preload="none"/><MusicDock/>{value.open&&<MusicPanel key={value.epoch}/>}</MusicContext.Provider>;}
