'use client';
import Link from 'next/link';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {Play,Pause,X} from 'lucide-react';
import {ApiError,subscribeIdentity,subscribeIdentityInvalidation} from '@/lib/auth-client';
import {requestAudioFocus,subscribeAudioFocus} from '@/lib/music/audio-focus';
import {seriesError} from '@/lib/series/api';
import {seriesProgressWriter} from '@/lib/series/progress';
import type {SeriesAsset} from '@/lib/series/types';
import styles from './series.module.css';

export type SeriesTrack={seriesId:string;chapterId:string;title:string;asset:SeriesAsset};
type Context={track:SeriesTrack|null;play:(track:SeriesTrack,queue:SeriesTrack[])=>void};
const SeriesContext=createContext<Context|null>(null);

export function useSeriesPlayer(){
 const context=useContext(SeriesContext);
 if(!context)throw Error('SERIES_PLAYER_REQUIRED');
 return context;
}

function timestamp(seconds:number){
 const value=Math.floor(seconds);
 return Math.floor(value/60)+':'+String(value%60).padStart(2,'0');
}

export default function SeriesPlayer({children}:{children:ReactNode}){
 const audio=useRef<HTMLAudioElement>(null),queue=useRef<SeriesTrack[]>([]),current=useRef<SeriesTrack|null>(null);
 const writer=useRef<ReturnType<typeof seriesProgressWriter>|null>(null),finished=useRef(false),continuous=useRef(false);
 const [track,setTrack]=useState<SeriesTrack|null>(null),[playing,setPlaying]=useState(false),[error,setError]=useState('');
 const [position,setPosition]=useState(0),[duration,setDuration]=useState(0),[speed,setSpeed]=useState(1),[auto,setAuto]=useState(false);
 function save(immediate=false){
  const element=audio.current;
  if(element&&current.current&&element.readyState>=1&&Number.isFinite(element.currentTime))
   writer.current?.update(Math.round(element.currentTime*10)/10,finished.current,immediate);
 }
 function clear(persist:boolean){
  const element=audio.current;
  if(persist)save(true);
  current.current=null;writer.current=null;queue.current=[];
  if(element){element.pause();element.removeAttribute('src');element.load();}
  setTrack(null);setPlaying(false);setError('');
 }
 useEffect(()=>{
  const off=subscribeAudioFocus(source=>{if(source!=='series')audio.current?.pause();});
  const signOut=subscribeIdentityInvalidation(()=>clear(false));
  const identity=subscribeIdentity(()=>clear(false));
  const flush=()=>save(true);
  window.addEventListener('pagehide',flush);
  return()=>{off();signOut();identity();window.removeEventListener('pagehide',flush);};
 },[]);
 function resume(){
  const element=audio.current,item=current.current;
  if(!element||!item)return;
  setError('');
  requestAudioFocus('series');
  void element.play().catch(cause=>{
   if(current.current===item&&cause?.name!=='AbortError')setError('音频暂时无法播放，请重试。');
  });
 }
 function play(item:SeriesTrack,tracks:SeriesTrack[]){
  const element=audio.current;
  if(!element||!item.asset.available)return;
  queue.current=tracks;
  if(current.current?.chapterId===item.chapterId){resume();return;}
  save(true);
  current.current=item;finished.current=item.asset.progress.complete;
  writer.current=seriesProgressWriter(item.chapterId,'audio',item.asset.progress,cause=>{
   if(current.current===item)setError(seriesError(cause,'播放进度保存失败。'));
  });
  setTrack(item);setPosition(item.asset.progress.position);setDuration(0);setPlaying(false);
  element.src=item.asset.url;
  element.playbackRate=speed;
  resume();
 }
 async function reportMediaError(){
  const item=current.current;
  if(!item)return;
  setPlaying(false);
  setError('音频读取失败。请检查 OpenList 设置或重新扫描。');
  try{
   const response=await fetch(item.asset.url,{credentials:'same-origin',cache:'no-store',headers:{Range:'bytes=0-0'},signal:AbortSignal.timeout(10000)});
   if(response.ok){await response.body?.cancel();return;}
   const problem=await response.json().catch(()=>null) as {error?:{code?:string}}|null;
   if(current.current===item&&problem?.error?.code)
    setError(seriesError(new ApiError(problem.error.code),'音频读取失败。请检查 OpenList 设置或重新扫描。'));
  }catch{/* 保留播放器已有提示。 */}
 }
 function ended(){
  const item=current.current;
  if(!item)return;
  finished.current=true;save(true);setPlaying(false);
  if(!continuous.current)return;
  const index=queue.current.findIndex(candidate=>candidate.chapterId===item.chapterId);
  const next=index>=0?queue.current.slice(index+1).find(candidate=>candidate.asset.available):null;
  if(next)play(next,queue.current);
 }
 return <SeriesContext.Provider value={{track,play}}>
  {children}
  <audio ref={audio} preload="metadata" data-series-audio="" onPlay={()=>setPlaying(true)} onPause={()=>{setPlaying(false);save(true);}}
   onLoadedMetadata={event=>{
    const element=event.currentTarget,item=current.current;
    if(!item||!Number.isFinite(element.duration))return;
    const saved=item.asset.progress.position;
    element.currentTime=saved>=element.duration?0:Math.min(saved,element.duration);
    setPosition(element.currentTime);setDuration(element.duration);
   }}
   onTimeUpdate={event=>{if(current.current){setPosition(event.currentTarget.currentTime);save();}}}
   onSeeked={()=>save(true)} onEnded={ended}
   onError={()=>void reportMediaError()}/>
  {track&&<aside className={styles.player} aria-label="专栏播放器">
   <button type="button" className={styles.playButton} aria-label={playing?'暂停专栏':'继续播放专栏'} onClick={()=>playing?audio.current?.pause():resume()}>
    {playing?<Pause size={18}/>:<Play size={18}/>}
   </button>
   <Link className={styles.nowPlaying} href={'/series?series='+track.seriesId+'&chapter='+track.chapterId}>{track.title}</Link>
   <div className={styles.audioTimeline}>
    <span>{timestamp(position)}</span>
    <input aria-label="音频进度" type="range" min={0} max={duration||1} step={.1} value={Math.min(position,duration||1)} disabled={!duration}
     onChange={event=>{if(audio.current)audio.current.currentTime=Number(event.currentTarget.value);}}/>
    <span>{timestamp(duration)}</span>
   </div>
   <label className={styles.playerControl}><span className={styles.visuallyHidden}>播放倍速</span>
    <select aria-label="播放倍速" value={speed} onChange={event=>{const next=Number(event.currentTarget.value);setSpeed(next);if(audio.current)audio.current.playbackRate=next;}}>
     {[.75,1,1.25,1.5,1.75,2].map(value=><option key={value} value={value}>{value}×</option>)}
    </select>
   </label>
   <label className={styles.playerControl}><input type="checkbox" checked={auto} onChange={event=>{continuous.current=event.currentTarget.checked;setAuto(event.currentTarget.checked);}}/>连续播放</label>
   <button type="button" className={styles.playerControl} aria-label="关闭专栏播放器" onClick={()=>clear(true)}><X size={18}/></button>
   {error&&<p role="alert">{error}</p>}
  </aside>}
 </SeriesContext.Provider>;
}
