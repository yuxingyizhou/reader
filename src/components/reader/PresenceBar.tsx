'use client';
import {useEffect,useRef,useState} from 'react';
import type {Seat} from '@/lib/types';
import {duration} from '@/lib/format';
export default function PresenceBar({seats,seconds,room,onReturn,onSound,currentUserId}:{seats:Seat[];seconds:number;room:string;onReturn:()=>void;onSound?:()=>void;currentUserId?:string}){
 const [open,setOpen]=useState(false),root=useRef<HTMLElement>(null),trigger=useRef<HTMLButtonElement>(null),others=currentUserId?seats.filter(s=>s.userId!==currentUserId).length:Math.max(0,seats.length-1);
 useEffect(()=>{if(!open)return;const down=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);},key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.current?.focus();}};document.addEventListener('pointerdown',down);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',down);document.removeEventListener('keydown',key);};},[open]);
 return <aside className="presence-dock" aria-label="共读状态" ref={root}><button ref={trigger} type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><span className="presence-dots" aria-hidden="true">{seats.slice(0,6).map(s=><i key={s.userId} className={s.state==='reading'?'reading':'resting'}/>)}</span><span>{others?`${others} 人共读`:'独自阅读'}</span><small>{duration(seconds)}</small></button>{open&&<div className="presence-panel"><strong>{room}</strong><ul>{seats.map(s=><li key={s.userId}><span>{s.nickname}</span><small>{s.state==='reading'?'正在阅读':s.state==='prompt'?'等待确认':'休息中'}</small></li>)}</ul><div>{onSound&&<button onClick={()=>{setOpen(false);onSound();}}>声音设置</button>}<button type="button" onClick={()=>{setOpen(false);onReturn();}}>返回书房</button></div></div>}</aside>;
}
