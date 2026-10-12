'use client';
import {Play} from 'lucide-react';
import {useMusic} from './MusicProvider';
import type {MusicTrack} from '@/lib/music/types';
export default function TrackList({items}:{items:MusicTrack[]}){const m=useMusic();return <ol className="music-tracks">{items.map((t,i)=><li key={t.id}><button aria-label={`播放 ${t.title}`} aria-current={m.currentTrack?.id===t.id?'true':undefined} onClick={()=>void m.play(t,items)}><span className="music-track-number">{m.currentTrack?.id===t.id?<Play size={14}/>:i+1}</span><span className="music-track-copy"><strong>{t.title}</strong><small>{t.artists.join(' / ')} · {t.album}</small></span><small>{Math.floor(t.durationMs/60000)}:{String(Math.floor(t.durationMs/1000)%60).padStart(2,'0')}</small></button></li>)}</ol>;}
