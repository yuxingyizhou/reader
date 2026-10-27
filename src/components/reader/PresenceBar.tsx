'use client';
import {useState} from 'react';
import type {Seat} from '@/lib/types';
import {duration} from '@/lib/format';
export default function PresenceBar({seats,seconds,room,onReturn,onSound}:{seats:Seat[];seconds:number;room:string;onReturn:()=>void;onSound?:()=>void}){
 const [open,setOpen]=useState(false);
 return <aside className="presence-dock" aria-label="共读状态"><button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><span className="presence-dots" aria-hidden="true">{seats.slice(0,6).map(s=><i key={s.userId} className={s.state==='reading'?'reading':'resting'}/>)}</span><span>{seats.length>1?`${seats.length-1} 人与你共读`:'安静地读一会儿'}</span><small>{duration(seconds)}</small></button><button type="button" onClick={onReturn}>返回书房</button>{open&&<div className="presence-panel"><strong>{room}</strong><ul>{seats.map(s=><li key={s.userId}><span>{s.nickname}</span><small>{s.state==='reading'?'正在阅读':s.state==='prompt'?'等待确认':'休息中'}</small></li>)}</ul>{onSound&&<button onClick={()=>{setOpen(false);onSound();}}>声音设置</button>}<button onClick={()=>setOpen(false)}>收起</button></div>}</aside>;
}
