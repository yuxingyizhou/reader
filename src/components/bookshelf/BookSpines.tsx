'use client';
import type {CSSProperties} from 'react';
import type {ShelfItem} from '@/lib/bookshelf/types';
import styles from './BookSpines.module.css';

const palettes=[
 ['#354451','#f3eee3'],['#aeb8b1','#263b36'],['#826850','#fff1dc'],
 ['#5b6650','#f8f3df'],['#933e3e','#fff0dd'],['#d8c6a5','#483a30'],
 ['#44413e','#f7f0e6'],['#7a859c','#fffaf0'],['#b0a267','#282e23'],
 ['#d0aca0','#422e30'],['#eeebe0','#57544c'],['#4b5269','#f5eadc'],
];

function appearance(id:string):CSSProperties{
 let seed=2166136261;
 for(const char of id)seed=Math.imul(seed^char.charCodeAt(0),16777619)>>>0;
 const [paper,ink]=palettes[seed%palettes.length];
 return {'--spine-height':`${[184,194,206,218,230][(seed>>>8)%5]}px`,
  '--spine-width':`${[38,42,46,51,56][(seed>>>16)%5]}px`,
  '--spine-paper':paper,'--spine-ink':ink} as CSSProperties;
}

export default function BookSpines({items,onOpen}:{items:ShelfItem[];onOpen:(item:ShelfItem)=>void}){
 if(!items.length)return null;
 return <section className={styles.shelf} aria-label="书脊书架">
  <div className={styles.caption}><span>本页藏书 · 点击书脊查看详情</span><span>横向浏览 →</span></div>
  <div className={`shelf-spines ${styles.track}`} role="group" aria-label="本页书籍">
   {items.map(item=>{
    const vertical=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(item.title);
    return <button key={item.id} type="button" className={`shelf-spine ${styles.spine}`} style={appearance(item.id)}
     aria-label={`打开《${item.title}》的书籍详情`} title={`${item.title} · ${item.author}`} onClick={()=>onOpen(item)}>
     <span className={`shelf-spine-title ${vertical?styles.vertical:styles.rotated}`}>{item.title}</span>
     <span className={styles.author} aria-hidden="true">{item.author}</span>
    </button>;
   })}
  </div>
 </section>;
}
