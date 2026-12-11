'use client';
import Link from 'next/link';
import {useLayoutEffect,useRef,useState} from 'react';
import {BookOpen,Headphones,Search,TriangleAlert} from 'lucide-react';
import type {SeriesChapter} from '@/lib/series/types';
import styles from './series.module.css';

export function chapterNumber(chapter:SeriesChapter){
 return chapter.number===null?'':String(chapter.number).padStart(3,'0');
}

function searchTerm(value:string){
 return value.normalize('NFKC').trim().toLowerCase();
}

export default function SeriesChapterDirectory({seriesId,chapters,currentId,onNavigate}:{
 seriesId:string;chapters:SeriesChapter[];currentId?:string;onNavigate:()=>void;
}){
 const [query,setQuery]=useState('');
 const scroller=useRef<HTMLDivElement>(null),positioned=useRef(false),fullPosition=useRef(0),previousTerm=useRef('');
 const term=searchTerm(query),number=/^\d+$/.test(term)?Number(term):null;
 const matches=term?chapters.filter(chapter=>(number!==null&&chapter.number===number)||searchTerm(chapter.title).includes(term)):chapters;

 useLayoutEffect(()=>{
  const list=scroller.current;
  if(!list||positioned.current||!currentId)return;
  const position=()=>{
   if(!list.clientHeight)return;
   const active=list.querySelector('[aria-current="page"]');
   if(!active)return;
   const row=active.getBoundingClientRect(),pane=list.getBoundingClientRect();
   if(row.top<pane.top||row.bottom>pane.bottom)list.scrollTop+=row.top-pane.top-(pane.height-row.height)/2;
   positioned.current=true;
   observer.disconnect();
  };
  const observer=new ResizeObserver(position);
  observer.observe(list);
  position();
  return()=>observer.disconnect();
 },[currentId]);

 useLayoutEffect(()=>{
  const list=scroller.current;
  if(!list||previousTerm.current===term)return;
  list.scrollTop=term?0:fullPosition.current;
  previousTerm.current=term;
 },[term]);

 return <div className={styles.chapterDirectory}>
  <label className={styles.chapterSearch}>
   <Search size={16} aria-hidden="true"/>
   <input type="search" value={query} aria-label="搜索章节" placeholder="搜索编号或标题" onChange={event=>{
    const next=event.currentTarget.value;
    if(!term&&searchTerm(next))fullPosition.current=scroller.current?.scrollTop??0;
    setQuery(next);
   }}/>
  </label>
  <div ref={scroller} className={styles.chapterScroller}>
   {matches.length?<ol className={styles.chapters}>{matches.map(chapter=><li key={chapter.id}>
    <Link href={'/series?series='+seriesId+'&chapter='+chapter.id} aria-current={currentId===chapter.id?'page':undefined}
     onNavigate={onNavigate} scroll={false} prefetch={false}>
     <span className={styles.chapterNumber}>{chapterNumber(chapter)}</span>
     <span className={styles.chapterTitle} title={chapter.title}>{chapter.title}</span>
     <span className={styles.chapterIcons}>
      {chapter.pdf?.available&&<BookOpen size={15} role="img" aria-label="PDF"/>}
      {chapter.audio?.available&&<Headphones size={15} role="img" aria-label="音频"/>}
      {!chapter.pdf?.available&&!chapter.audio?.available&&<TriangleAlert size={15} role="img" aria-label="文件失联"/>}
     </span>
    </Link>
   </li>)}</ol>:<p className={styles.chapterEmpty} role="status">{term?'没有匹配的章节':'还没有章节'}</p>}
  </div>
 </div>;
}
