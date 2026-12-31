import {useState,useEffect,useRef,type ReactNode} from 'react';
import {ArrowLeft,ChevronUp,Link2} from 'lucide-react';
import type {PublicLibraryBook as Book} from '@/lib/library/models';
import {PublicCover,BookInformation} from '../PublicBookCollection';
import css from './chart.module.css';

export default function Guide({resize,category,books,reading,read,expanded,expand,searchBox,feedback,copy,clear,sort,order,query}:{
 resize:(width:number)=>void;category:string;books:Book[];reading:Book|null;read:(b:Book|null)=>void;expanded:boolean;expand:(open:boolean)=>void;
 searchBox:ReactNode;feedback:ReactNode;copy?:(id?:string)=>void;clear:()=>void;sort:string;order:(s:string)=>void;query:string;
}){
 const drag=useRef<number|null>(null);
 const [half,snap]=useState(true);
 const list=useRef<HTMLDivElement>(null),back=useRef<HTMLButtonElement>(null),trigger=useRef<HTMLButtonElement|null>(null);
 useEffect(()=>{if(list.current)list.current.scrollTop=0;},[category,sort,query]);
 useEffect(()=>{
  function focus(){
   read(null);expand(true);
   requestAnimationFrame(()=>document.getElementById('atlas-search')?.focus({preventScroll:true}));
  }
  document.addEventListener('atlas-search',focus);
  return()=>document.removeEventListener('atlas-search',focus);
 },[read,expand]);
 useEffect(()=>{if(reading)back.current?.focus({preventScroll:true});},[reading]);
 function close(){
  read(null);
  requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
 }
 return <aside className={css.guide} data-expanded={expanded} data-half={half&&!reading} data-reading={!!reading} aria-label="藏书图鉴" onKeyDown={e=>{
  if(e.key==='Escape'){if(reading)close();else expand(false);}
 }}>
  <div className={css.grip} onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))resize(Math.max(250,Math.min(440,innerWidth-e.clientX)));}}/>
  <button onPointerDown={e=>{drag.current=e.clientY;e.currentTarget.setPointerCapture(e.pointerId);}} onPointerUp={e=>{
    const delta=(drag.current??e.clientY)-e.clientY;
    if(Math.abs(delta)<20){drag.current=null;return;}
    const level=(expanded?half?1:2:0)+Math.sign(delta)*(Math.abs(delta)>innerHeight*.35?2:1);
    snap(level<2);expand(level>0);
  }} className={css.handle} aria-expanded={expanded} onClick={()=>{if(reading){close();return;}if(drag.current===null||!matchMedia("(max-width:800px)").matches){snap(true);expand(!expanded);}drag.current=null;}}>
   {reading?'返回书目':expanded?'收起图鉴':category||'藏书图鉴'} · {books.length} 本 <ChevronUp size={17}/>
  </button>
  <section hidden={!!reading} className={css.browse}>
   <div className={css.identity}><h1 title={category}>{category||'全部藏书'}</h1><span>{books.length} 本藏书</span></div>
   <div className={css.tools}>{searchBox}
    <select aria-label="书籍排序" title="书籍排序" value={sort} onChange={e=>order(e.target.value)}>
     <option value="default">默认</option><option value="title">书名</option><option value="year">出版年</option>
    </select>
   </div>
   {feedback}
   <div className={css.list} ref={list}>
    {books.map((book,i)=><button key={book.publicId||book.coverUrl||i} onClick={e=>{trigger.current=e.currentTarget;read(book);}}>
     <PublicCover book={book} decorative eager={i<6}/>
     <strong>{book.title}</strong><span>{book.author}</span>
    </button>)}
    {!books.length&&<p>没有符合条件的藏书。<button onClick={clear}>清除筛选</button></p>}
   </div>
  </section>
  {reading&&<section className={css.detail}>
   <div><button ref={back} onClick={close}><ArrowLeft size={18}/> 返回图鉴</button>
    {reading.publicId&&<button onClick={()=>copy?.(reading.publicId)}><Link2 size={17}/> 复制此书链接</button>}</div>
   <h2>{reading.title}</h2><BookInformation book={reading}/>
   <div className={css.neighbors}>{[-1,1].map(step=>{
    const i=books.indexOf(reading),next=books[i+step];
    return <button key={step} disabled={i<0||!next} onClick={()=>{read(next);back.current?.parentElement?.parentElement?.scrollTo(0,0);}}>{step<0?'上一本':'下一本'}</button>;
   })}</div>
  </section>}
 </aside>;
}
