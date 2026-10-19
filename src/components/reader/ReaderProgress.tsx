'use client';
import {useEffect,useRef,useState} from 'react';
export default function ReaderProgress({progress,busy,onSeek}:{progress:number;busy:boolean;onSeek:(value:number)=>void}){
 const [draft,setDraft]=useState<number|null>(null),[percent,setPercent]=useState('');
 const pending=useRef<number|null>(null),committed=useRef(false);
 useEffect(()=>{if(draft===null)setPercent(String(Math.round(progress*1000)/10));},[progress,draft]);
 const preview=(value:number)=>{pending.current=value;committed.current=false;setDraft(value);};
 const commit=()=>{const value=pending.current;if(value===null||committed.current)return;committed.current=true;pending.current=null;setDraft(null);onSeek(value/100);};
 const cancel=()=>{pending.current=null;setDraft(null);};
 return <div className="reader-progress-control"><label className="reader-progress-track"><span>{draft===null?'全书进度':'松开跳转'} <strong>约 {(draft??progress*100).toFixed(1)}%</strong></span><input type="range" min="0" max="100" step="0.1" value={draft??progress*100} aria-label="全书阅读进度" aria-valuetext={`全书约 ${(draft??progress*100).toFixed(1)}%`} disabled={busy} onChange={event=>preview(Number(event.target.value))} onPointerUp={commit} onPointerCancel={cancel} onKeyUp={event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key))commit();}} onBlur={commit}/></label><form onSubmit={event=>{event.preventDefault();if(percent.trim()==='')return;const value=Number(percent);if(Number.isFinite(value)&&value>=0&&value<=100){cancel();onSeek(value/100);}}}><label><span className="reader-sr-only">跳转到百分比</span><input type="number" min="0" max="100" step="0.1" value={percent} onChange={event=>setPercent(event.target.value)} disabled={busy}/><span>%</span></label><button type="submit" disabled={busy} aria-label="跳转进度">跳转</button></form></div>;
}
