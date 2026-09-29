'use client';
import {useState} from 'react';
import type {ShelfBook} from '@/lib/types';
import {duration} from '@/lib/format';
export default function Amber({item,onOpen}:{item:ShelfBook;onOpen:()=>void}){
 const [angle,setAngle]=useState(0);const unlocked=Boolean(item.amberCreatedAt);
 return <article className={`amber-card ${unlocked?'amber-ready':''}`}><button className="amber-view" aria-label={unlocked?`查看《${item.book.title}》的琥珀`:`查看《${item.book.title}》的阅读进度`} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();setAngle((e.clientX-r.left-r.width/2)/r.width*28);}} onPointerLeave={()=>setAngle(0)} onClick={onOpen}><span className="amber-stone" style={{transform:`rotateY(${angle}deg) rotateZ(-8deg)`}}><span className="amber-inclusion"><i/><i/><i/></span><span className="amber-glint"/><span className="amber-speck one"/><span className="amber-speck two"/></span><span className="amber-shadow"/></button><h3>{item.book.title}</h3><p>{item.book.author}</p>{item.amberCreatedAt&&<p className="small-copy">形成于 {new Date(item.amberCreatedAt).toLocaleDateString('zh-CN')}</p>}<small>{unlocked?`琥珀已形成 · ${duration(item.seconds)}`:`${(item.seconds/3600).toFixed(1)} / 5 小时`}</small>{!unlocked&&<progress value={Math.min(item.seconds,18000)} max={18000} aria-label={`${item.book.title}五小时进度`}/>}<button className="text-button" onClick={onOpen}>{unlocked?'打开琥珀与笔记':'查看阅读记录'}</button></article>;
}
