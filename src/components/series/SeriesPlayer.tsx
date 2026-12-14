'use client';
import Link from 'next/link';
import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {Play,Pause} from 'lucide-react';
import OverflowMenu from '@/components/shared/OverflowMenu';
import {ApiError,subscribeIdentity,subscribeIdentityInvalidation} from '@/lib/auth-client';
import {requestAudioFocus,subscribeAudioFocus} from '@/lib/music/audio-focus';
import {seriesApi,seriesError} from '@/lib/series/api';
import {seriesProgressWriter} from '@/lib/series/progress';
import type {SeriesAsset,SeriesProgress} from '@/lib/series/types';
import styles from './series.module.css';

export type SeriesTrack={seriesId:string;chapterId:string;title:string;asset:SeriesAsset};
type Lesson={track:SeriesTrack;queue:SeriesTrack[]};
type Context={stopSeries:(id:string)=>void;setLesson:(lesson:Lesson|null)=>void;dockSpace:number};
type ProgressWriter=ReturnType<typeof seriesProgressWriter>;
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
 const dock=useRef<HTMLElement>(null);
 const writers=useRef(new Map<string,ProgressWriter>()),writer=useRef<ProgressWriter|null>(null);
 const startAt=useRef(0),finished=useRef(false),continuous=useRef(false);
 const [track,setTrack]=useState<SeriesTrack|null>(null),[playing,setPlaying]=useState(false),[error,setError]=useState('');
 const [lesson,setLesson]=useState<Lesson|null>(null),[dockSpace,setDockSpace]=useState(0);
 const [progressError,setProgressError]=useState(''),[conflict,setConflict]=useState(false),[syncing,setSyncing]=useState(false);
 const [position,setPosition]=useState(0),[duration,setDuration]=useState(0),[speed,setSpeed]=useState(1),[auto,setAuto]=useState(false);
 const visible=track??lesson?.track;
 const hasDock=!!visible;
 useLayoutEffect(()=>{
  const element=dock.current;
  if(!hasDock||!element){setDockSpace(0);return;}
  const measure=()=>setDockSpace(Math.ceil(window.innerHeight-element.getBoundingClientRect().top)+6);
  const observer=new ResizeObserver(measure);
  observer.observe(element);window.addEventListener('resize',measure);measure();
  return()=>{observer.disconnect();window.removeEventListener('resize',measure);};
 },[hasDock]);
 function save(immediate=false){
  const element=audio.current;
  if(element&&current.current&&element.readyState>=1&&Number.isFinite(element.currentTime))
   writer.current?.update(Math.round(element.currentTime*10)/10,finished.current,immediate);
 }
 function clear(persist:boolean){
  const element=audio.current;
  if(persist)save(true);
  else{writers.current.clear();setLesson(null);}
  current.current=null;writer.current=null;queue.current=[];
  if(element){element.pause();element.removeAttribute('src');element.load();}
  setTrack(null);setPlaying(false);setError('');setProgressError('');setConflict(false);setSyncing(false);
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
  let sink=writers.current.get(item.chapterId);
  if(!sink){
   sink=seriesProgressWriter(item.chapterId,'audio',item.asset.progress,cause=>{
    if(current.current?.chapterId!==item.chapterId)return;
    setConflict(cause instanceof ApiError&&cause.code==='REVISION_CONFLICT');
    setProgressError(seriesError(cause,'播放进度保存失败。'));
   },()=>{if(writer.current===sink)setProgressError('');});
   writers.current.set(item.chapterId,sink);
  }else if(sink.hasConflict){
   // The chapter view may already have fetched a newer revision since the conflict.
   sink.recover(item.asset.progress);
  }
  const saved=sink.positionForPlayback(item.asset.progress);
  current.current=item;writer.current=sink;startAt.current=saved.position;finished.current=saved.complete;
  setConflict(sink.hasConflict);setProgressError(sink.hasConflict?'云端进度已更新。':'');setSyncing(false);
  setTrack(item);setPosition(saved.position);setDuration(0);setPlaying(false);
  element.src=item.asset.url;
  element.playbackRate=speed;
  resume();
 }
 function applyPosition(element:HTMLAudioElement,saved:Pick<SeriesProgress,'position'>){
  element.currentTime=saved.position>=element.duration?0:saved.position;
  setPosition(element.currentTime);
 }
 async function syncProgress(){
  const item=current.current,sink=writer.current,element=audio.current;
  if(!item||!sink||!element)return;
  setSyncing(true);
  try{
   const detail=await seriesApi.detail(item.seriesId);
   if(current.current!==item)return;
   const remote=detail.chapters.find(chapter=>chapter.id===item.chapterId)?.audio?.progress;
   if(!remote||!sink.recover(remote)){setProgressError('暂时无法同步云端进度，请重试。');return;}
   startAt.current=remote.position;finished.current=remote.complete;
   if(element.readyState>=1&&Number.isFinite(element.duration))applyPosition(element,remote);
   setProgressError('');setConflict(false);
  }catch{
   if(current.current===item)setProgressError('暂时无法同步云端进度，请重试。');
  }finally{if(current.current===item)setSyncing(false);}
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
 function togglePlayback(){
  if(playing)audio.current?.pause();
  else if(track)resume();
  else if(lesson)play(lesson.track,lesson.queue);
 }
 return <SeriesContext.Provider value={{setLesson,dockSpace,stopSeries:id=>{if(current.current?.seriesId===id)clear(false);}}}>
  {children}
  <audio ref={audio} preload="metadata" data-series-audio="" onPlay={()=>setPlaying(true)} onPause={()=>{setPlaying(false);save(true);}}
   onLoadedMetadata={event=>{
    const element=event.currentTarget,item=current.current;
    if(!item||!Number.isFinite(element.duration))return;
    applyPosition(element,{position:startAt.current});setDuration(element.duration);
   }}
   onTimeUpdate={event=>{if(current.current){setPosition(event.currentTarget.currentTime);save();}}}
   onSeeked={()=>save(true)} onEnded={ended}
   onError={()=>void reportMediaError()}/>
  {visible&&<aside ref={dock} className={styles.player} aria-label="专栏播放器">
   <button type="button" className={styles.playButton} aria-label={playing?'暂停专栏':track?'继续播放专栏':'播放音频'} onClick={togglePlayback}>
    {playing?<Pause size={18}/>:<Play size={18}/>}
   </button>
   <Link className={styles.nowPlaying} href={'/series?series='+visible.seriesId+'&chapter='+visible.chapterId}>{visible.title}</Link>
   <div className={styles.audioTimeline}>
    <span>{timestamp(track?position:visible.asset.progress.position)}</span>
    <input aria-label="音频进度" type="range" min={0} max={duration||1} step={.1} value={Math.min(position,duration||1)} disabled={!duration}
     onChange={event=>{if(audio.current)audio.current.currentTime=Number(event.currentTarget.value);}}/>
    <span>{duration?timestamp(duration):'—'}</span>
   </div>
   <label className={styles.playerControl}><span className={styles.visuallyHidden}>播放倍速</span>
    <select aria-label="播放倍速" value={speed} onChange={event=>{const next=Number(event.currentTarget.value);setSpeed(next);if(audio.current)audio.current.playbackRate=next;}}>
     {[.75,1,1.25,1.5,1.75,2].map(value=><option key={value} value={value}>{value}×</option>)}
    </select>
   </label>
   <div className={styles.playerMenu}><OverflowMenu label="音频更多操作" items={[
    {label:'连续播放',selected:auto,action:()=>{continuous.current=!auto;setAuto(!auto);}},
    ...(track?[{label:lesson?'停止播放':'关闭专栏播放器',action:()=>clear(true)}]:[])
   ]}/></div>
   {lesson&&track&&lesson.track.chapterId!==track.chapterId&&<button type="button" className={styles.switchAudio}
    onClick={()=>play(lesson.track,lesson.queue)}>播放本讲</button>}
   {error&&<p role="alert">{error}</p>}
   {progressError&&<p role="alert">{progressError} {conflict&&<button type="button" className="quiet-link"
    disabled={syncing} onClick={()=>void syncProgress()}>{syncing?'正在同步…':'同步云端进度'}</button>}</p>}
  </aside>}
 </SeriesContext.Provider>;
}
