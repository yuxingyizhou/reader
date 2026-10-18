'use client';
import {useState} from 'react';
import dynamic from 'next/dynamic';
import type {ShelfBook} from '@/lib/types';
import {duration} from '@/lib/format';
import Dialog from './bookshelf/Dialog';
import {amberPoster,amberVariant} from './amber/variant';
import AmberBoundary from './amber/AmberBoundary';
const AmberViewer=dynamic(()=>import('./amber/AmberViewer'),{ssr:false,loading:()=> <p className="amber-loading" role="status">正在点亮琥珀…</p>});
export default function Amber({item,onOpen}:{item:ShelfBook;onOpen:()=>void}){
 const [open,setOpen]=useState(false),unlocked=Boolean(item.amberCreatedAt),poster=amberPoster(item.book.id);
 return <article className={`amber-card ${unlocked?'amber-ready':'amber-forming'}`}>
  <button className="amber-view amber-poster-view" aria-label={unlocked?`查看《${item.book.title}》的琥珀`:`查看《${item.book.title}》的阅读进度`} onClick={()=>unlocked?setOpen(true):onOpen()}>
   <img src={poster} alt="" loading="lazy" decoding="async" width={600} height={540}/><span className="amber-card-hint">{unlocked?'转动，看看里面的书':'等待时光凝结'}</span>
  </button>
  <h3 title={item.book.title}>{item.book.title}</h3><p>{item.book.author}</p>{item.amberCreatedAt&&<p className="small-copy">形成于 {new Date(item.amberCreatedAt).toLocaleDateString('zh-CN')}</p>}
  <small>{unlocked?`琥珀已形成 · ${duration(item.seconds)}`:`${(item.seconds/3600).toFixed(1)} / 5 小时`}</small>
  {!unlocked&&<progress value={Math.min(item.seconds,18000)} max={18000} aria-label={`${item.book.title}五小时进度`}/>}
  <button className="text-button" onClick={onOpen}>{unlocked?'打开琥珀与笔记':'查看阅读记录'}</button>
  {open&&unlocked&&<Dialog label={`《${item.book.title}》的琥珀`} className="amber-dialog" onClose={()=>setOpen(false)}>
   <div className="amber-detail-heading"><span>阅读留下的琥珀</span><h2>{item.book.title}</h2><p>{item.book.author} · 累计阅读 {duration(item.seconds)}</p></div>
   <div className="amber-stage"><img className="amber-detail-poster" src={poster} alt="蜂蜜色琥珀包裹着一册小书" width={600} height={540}/><AmberBoundary><AmberViewer variant={amberVariant(item.book.id)} title={item.book.title}/></AmberBoundary></div>
   <div className="amber-detail-footer"><p>每一页都留在时间里。<small>形成于 {new Date(item.amberCreatedAt!).toLocaleDateString('zh-CN')}</small></p><button className="button secondary" onClick={()=>{setOpen(false);onOpen();}}>查看阅读记录与笔记</button></div>
  </Dialog>}
 </article>;
}
