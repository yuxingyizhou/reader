'use client';
import {useEffect,useRef} from 'react';
import type {PublicLibraryBook} from '@/lib/library/models';
import {BookSpine} from './upstream-jev/BookSpine';
import styles from './showcase.module.css';
export default function PublicBookMarquee({books,motion,onOpen,direction='left',publicRail=false}:{
 books:PublicLibraryBook[];motion:boolean;onOpen:(book:PublicLibraryBook)=>void;direction?:'left'|'right';publicRail?:boolean;
}) {
 const viewport=useRef<HTMLElement>(null);
 useEffect(()=>{
  const node=viewport.current;
  if(!node||!publicRail||!motion)return;
  const rail=node;
  const media=matchMedia('(min-width: 641px) and (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)');
  let frame=0,last=0,position=rail.scrollLeft,travel=1,visible=false;
  function advance(now:number){
   const limit=rail.scrollWidth-rail.clientWidth;
   if(last&&limit>1&&!rail.matches(':hover,:focus-within')){
    position=Math.min(limit,Math.max(0,position+Math.min(40,now-last)*.022*travel));
    if(position===limit)travel=-1;
    if(position===0)travel=1;
    rail.scrollLeft=position;
   }else position=rail.scrollLeft;
   last=now;
   frame=requestAnimationFrame(advance);
  }
  function sync(){
   cancelAnimationFrame(frame);last=0;
   if(visible&&media.matches)frame=requestAnimationFrame(advance);
  }
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  observer.observe(rail);media.addEventListener('change',sync);
  return()=>{observer.disconnect();cancelAnimationFrame(frame);media.removeEventListener('change',sync);};
 },[publicRail,motion]);
 const shown=books.slice(0,36);if(!shown.length)return null;
 return <section ref={viewport} className={styles.marquee} data-public-rail={publicRail||undefined} data-direction={direction} data-motion={motion?'on':'off'} aria-label={publicRail?'展台书脊':'浏览书脊'}><div className={styles.marqueeTrack}><div className={styles.sequence}>{shown.map((book,index)=>{const id=book.title+'|'+book.author;const seed=[...id].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,7);return <button key={book.publicId||index} className={styles.spineButton} aria-label={publicRail?`书脊：${book.title}`:`打开《${book.title}》`} onClick={event=>{event.currentTarget.focus({preventScroll:true});onOpen(book);}}><BookSpine book={{id,title:book.title,author:book.author,height:120+seed%35,width:32+(seed>>>8)%24,mark:'✦'}}/></button>;})}</div></div></section>;
}
