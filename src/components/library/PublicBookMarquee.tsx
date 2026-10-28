'use client';
import type {PublicLibraryBook} from '@/lib/library/models';
import {BookSpine} from './upstream-jev/BookSpine';
import styles from './showcase.module.css';
export default function PublicBookMarquee({books,motion,onOpen,direction='left'}:{books:PublicLibraryBook[];motion:boolean;onOpen:(book:PublicLibraryBook)=>void;direction?:'left'|'right'}) {
 const shown=books.slice(0,36);if(!shown.length)return null;
 return <section className={styles.marquee} data-direction={direction} data-motion={motion?'on':'off'} aria-label="浏览书脊"><div className={styles.marqueeTrack}><div className={styles.sequence}>{shown.map((book,index)=>{const id=book.title+'|'+book.author;const seed=[...id].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,7);return <button key={index} className={styles.spineButton} aria-label={`打开《${book.title}》`} onClick={()=>onOpen(book)}><BookSpine book={{id,title:book.title,author:book.author,height:120+seed%35,width:32+(seed>>>8)%24,mark:'✦'}}/></button>;})}</div></div></section>;
}
