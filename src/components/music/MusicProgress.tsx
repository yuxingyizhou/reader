'use client';
import {useEffect,useRef,useState} from 'react';
import {useMusic} from './MusicProvider';

const time=(n:number)=>`${Math.floor(n/60)}:${String(Math.floor(n)%60).padStart(2,'0')}`;

export default function MusicProgress(){
 const m=useMusic(),[preview,setPreview]=useState<number|null>(null),dragging=useRef(false),target=useRef<number|null>(null);
 const cancel=()=>{dragging.current=false;target.current=null;setPreview(null);};
 useEffect(()=>{if(m.loading)cancel();},[m.loading]);
 const duration=Math.max(0,m.duration),value=Math.max(0,Math.min(duration,preview??m.currentTime));
 return <label className="music-progress"><span>{time(value)}</span><input aria-label="播放进度" aria-valuetext={`${time(value)} / ${time(duration)}`} type="range" min={0} max={duration||1} step=".1" value={value} disabled={m.loading||duration<=0}
  onPointerDown={e=>{dragging.current=true;target.current=null;e.currentTarget.setPointerCapture(e.pointerId);}}
  onChange={e=>{const n=Number(e.currentTarget.value);if(dragging.current){target.current=n;setPreview(n);}else m.seek(n);}}
  onPointerUp={()=>{const n=target.current;cancel();if(n!==null)m.seek(n);}}
  onPointerCancel={cancel} onBlur={cancel}/><span>{time(duration)}</span></label>;
}
