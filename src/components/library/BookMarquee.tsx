'use client';
import {useEffect,useRef,useState} from 'react';
import type {ShelfItem} from '@/lib/bookshelf/types';
import {visualBook} from '@/lib/library/visual';
import {BookSpine} from './upstream-jev/BookSpine';
import styles from './showcase.module.css';
// CSS loop adapted from Jev ShelfRow; duplicate sequence is inert to accessibility.
export function BookMarquee({items,motion,onOpen,direction='left'}:{items:ShelfItem[];motion:boolean;direction?:'left'|'right';onOpen:(item:ShelfItem)=>void}){
 const ref=useRef<HTMLDivElement>(null),[repeats,setRepeats]=useState(1);
 const books=items.slice(0,36);
 useEffect(()=>{if(!ref.current||!books.length)return;const node=ref.current,viewport=node.closest('section')!;const resize=()=>{const children=Array.from(node.children).slice(0,books.length);const gap=parseFloat(getComputedStyle(node).columnGap)||0;const width=children.reduce((sum,child)=>sum+child.getBoundingClientRect().width+gap,0);if(width>0){const next=Math.max(1,Math.min(256,Math.ceil(viewport.clientWidth/width)));setRepeats(previous=>previous===next?previous:next);}};resize();const observer=new ResizeObserver(resize);observer.observe(viewport);if(node.firstElementChild)observer.observe(node.firstElementChild);return()=>observer.disconnect();},[books.length]);
 if(!books.length)return null;
 return <section className={styles.marquee} data-direction={direction} data-motion={motion?'on':'off'} aria-label="浏览书脊"><div className={styles.marqueeTrack}>{[0,1].map(copy=><div className={styles.sequence} key={copy} ref={copy===0?ref:undefined} aria-hidden={copy===1?true:undefined} inert={copy===1?true:undefined}>{Array.from({length:repeats},(_,repeat)=>books.map(item=><button key={`${repeat}-${item.id}`} className={styles.spineButton} aria-label={`打开《${item.title}》`} onClick={()=>onOpen(item)} tabIndex={repeat? -1:0}><BookSpine book={visualBook(item)}/></button>))}</div>)}</div></section>;
}
