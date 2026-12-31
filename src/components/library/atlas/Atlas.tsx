'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {periods,skies,type Climate,type Period,type Weather} from './conditions';
import {CloudSun,Maximize,Minimize,Pause,Play,RotateCcw,ChevronLeft,ChevronRight} from 'lucide-react';
import type {PublicLibraryBook as Book} from '@/lib/library/models';
import {groupBooks} from './regions';
import type {View,mount} from './controller';

import css from './atlas.module.css';

export type Memory={climate?:Climate;view?:View;elapsed:number;paused:boolean;page:number;key?:string;selection?:number};
export default function Atlas({reading,books,category,select,active,fail,memory}:{
 reading:boolean;books:Book[];category:string;select:(name:string,author?:string)=>void;active:boolean;fail:()=>void;memory:Memory;
}){
 const [tour,setTour]=useState(false),[quality,setQuality]=useState('auto');
 const groups=useMemo(()=>groupBooks(books),[books]),pages=Math.ceil(groups.length/6);
 const [page,setPage]=useState(memory.page),[paused,setPaused]=useState(()=>memory.paused||(!memory.key&&matchMedia('(prefers-reduced-motion: reduce)').matches));
 const [climate,setClimate]=useState<Climate>(memory.climate??{period:'auto',weather:'auto'});
 const [panel,setPanel]=useState(false);
 const [full,setFull]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{try{const prefs=JSON.parse(localStorage.getItem('reader:climate')||'{}');
  if(Object.hasOwn(periods,prefs.period)&&Object.hasOwn(skies,prefs.weather))setClimate({period:prefs.period,weather:prefs.weather});
  if(['auto','light','balanced','high'].includes(prefs.quality))setQuality(prefs.quality);
 }catch{}},[]);
 useEffect(()=>{if(panel)try{localStorage.setItem('reader:climate',JSON.stringify({...climate,quality}));}catch{}},[panel,climate,quality]);
 const index=groups.findIndex(([name])=>name===category);
 const current=index<0?Math.min(page,pages-1):Math.floor(index/6);
 const visible=groups.slice(current*6,current*6+6),selected=index<0?-1:index%6;
 const key=JSON.stringify(visible.map(([name])=>name));
 const canvas=useRef<HTMLCanvasElement>(null),container=useRef<HTMLDivElement>(null);
 const engine=useRef<ReturnType<typeof mount>|null>(null);
 const api=useRef({select,fail});api.current={select,fail};
 const state=useRef({quality,reading,active,climate,selected,paused,elapsed:memory.elapsed,view:memory.view,
  pick:(i:number,writer='')=>{const name=JSON.parse(memory.key!)[i];if(i<0)engine.current?.reset();api.current.select(name??'',writer);},fail:()=>api.current.fail()});
 useEffect(()=>{
  state.current.quality=quality;state.current.reading=reading;state.current.active=active;state.current.climate=memory.climate=climate;state.current.selected=selected;state.current.paused=paused;memory.paused=paused;memory.page=current;
  engine.current?.invalidate();
 },[selected,paused,current,memory,climate,active,panel,reading,quality]);
 useEffect(()=>{
  const options=state.current;
  memory.key=key;
  const buttons=()=>Array.from(container.current!.querySelectorAll<HTMLElement>('[data-island]'));
  if(engine.current){
   try{engine.current.switchGroup(JSON.parse(key),buttons());}catch{api.current.fail();}
   return;
  }
  let closed=false;
  void import('./controller').then(({mount})=>{
   if(closed)return;
   engine.current=mount(canvas.current!,JSON.parse(key),buttons(),options);
   setReady(true);
  }).catch(()=>{if(!closed)api.current.fail();});
  return()=>{closed=true;};
 },[key,memory]);
 useEffect(()=>{
  const options=state.current;
  const handle=()=>setFull(document.fullscreenElement===container.current?.parentElement);
  document.addEventListener('fullscreenchange',handle);
  return()=>{
   memory.selection=options.selected;memory.view=options.view;memory.elapsed=options.elapsed;
   document.removeEventListener('fullscreenchange',handle);engine.current?.dispose();engine.current=null;
  };
 },[memory]);
 useEffect(()=>{
  if(!tour||!active||reading||paused)return;
  const timer=setInterval(()=>{if(!document.hidden)api.current.select(visible[(selected+1)%visible.length][0]);},10000);
  return()=>clearInterval(timer);
 },[tour,active,reading,paused,selected,key]);
 function reset(){setTour(false);select('');setPage(current);engine.current?.reset();}
 return <div className={css.stage} ref={container}>
  <canvas onWheel={()=>setTour(false)} onKeyDown={e=>{setTour(false);if(e.key==="Escape")reset();}} onPointerDown={()=>{setTour(false);setPanel(false);}} ref={canvas} tabIndex={0} aria-label="晴日群岛，左拖环视，右拖平移，滚轮进退，方向键移动，Q 降低 E 升高，双指平移或缩放"/>
  {!ready&&<span className={css.wait} role="status">正在绘制群岛，可先从下方选择分类…</span>}
  <svg data-lines="" className={css.leaders} aria-hidden="true">{visible.map(([name])=><g key={name}><line/><circle r="4"/></g>)}</svg>
  {visible.map(([name,list],i)=><button data-island="" data-empty={!list.length} key={name} className={css.pin} onClick={()=>{setTour(false);if(selected===i)engine.current?.refocus();select(name);}}>
   <strong>{name}</strong><span>{list.length} 册</span>
  </button>)}
  <nav className={css.routes} aria-label="群岛导航">
   <button aria-pressed={!category} onClick={reset}>全景</button>
   {visible.map(([name],i)=><button key={name} aria-pressed={name===category} onClick={()=>{setTour(false);if(selected===i)engine.current?.refocus();select(name);}}>{name}</button>)}
  </nav>
  <div className={css.actions}>
   <button aria-label="时间与天气" title="时间与天气" aria-expanded={panel} onClick={()=>setPanel(!panel)}><CloudSun/></button>
   <button aria-label="复位" title="复位" onClick={reset}><RotateCcw/></button>
   <button aria-label={paused?'继续动态':'暂停动态'} title={paused?'继续动态':'暂停动态'} onClick={()=>setPaused(!paused)}>{paused?<Play/>:<Pause/>}</button>
   {document.fullscreenEnabled&&<button aria-label={full?'退出全屏':'全屏'} onClick={()=>void (full?document.exitFullscreen():container.current!.parentElement!.requestFullscreen()).catch(()=>{})}>{full?<Minimize/>:<Maximize/>}</button>}
  </div>
  {panel&&<div className={css.climate} onKeyDown={e=>{if(e.key==='Escape')setPanel(false);}}>
   <label>画质<select value={quality} onChange={e=>setQuality(e.target.value)}>{['自动','流畅','均衡','精致'].map((s,i)=><option key={s} value={['auto','light','balanced','high'][i]}>{s}</option>)}</select></label>
   <button type="button" onClick={()=>{if(!tour){setPaused(false);select(visible[(selected+1)%visible.length][0]);}setTour(!tour);setPanel(false);}}>{tour?'结束巡游':'群岛巡游'}</button>
   <label>时间<select aria-label="时间" value={climate.period} onChange={e=>setClimate({...climate,period:e.target.value as Period})}>
    {Object.entries(periods).map(([id,label])=><option value={id} key={id}>{label}</option>)}
   </select></label>
   <label>天气<select aria-label="天气" value={climate.weather} onChange={e=>setClimate({...climate,weather:e.target.value as Weather})}>
    {Object.entries(skies).map(([id,label])=><option value={id} key={id}>{label}</option>)}
   </select></label>
  </div>}
  {pages>1&&<div className={css.pager}>
   <button disabled={!current} aria-label="上一组岛屿" onClick={()=>{select('');setPage(current-1);}}><ChevronLeft/></button>
   {current+1} / {pages}
   <button disabled={current===pages-1} aria-label="下一组岛屿" onClick={()=>{select('');setPage(current+1);}}><ChevronRight/></button>
  </div>}
 </div>;
}
