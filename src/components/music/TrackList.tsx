'use client';
import {AlertCircle,LoaderCircle,Pause,Play} from 'lucide-react';
import {useMusic} from './MusicProvider';
import type {MusicTrack} from '@/lib/music/types';
export default function TrackList({items,source}:{items:MusicTrack[];source?:import('@/lib/music/memory').Source}){
 const m=useMusic();
 return <ol className="music-tracks">{items.map((t,i)=>{
  const current=m.currentTrack?.id===t.id;
  const state=current?(m.loading?'加载中':m.error?'播放失败':m.playing?'播放中':'已暂停'):'';
  const Icon=m.loading?LoaderCircle:m.error?AlertCircle:m.playing?Play:Pause;
  return <li key={t.id}><button aria-label={`播放 ${t.title}`} aria-current={current?'true':undefined} onClick={()=>void m.play(t,items,source)}>
   <span className="music-track-number" aria-hidden="true">{current?<Icon size={14} className={m.loading?'music-spinner':undefined}/>:i+1}</span>
   <span className="music-track-copy"><strong title={t.title}>{t.title}</strong><small title={`${t.artists.join(' / ')} · ${t.album}`}>{t.artists.join(' / ')} · {t.album}</small></span>
   {current&&<span className="music-track-state">{state}</span>}<small className="music-track-duration">{Math.floor(t.durationMs/60000)}:{String(Math.floor(t.durationMs/1000)%60).padStart(2,'0')}</small>
  </button></li>;
 })}</ol>;
}
