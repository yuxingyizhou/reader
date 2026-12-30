import {useEffect,useRef,type ReactNode} from 'react';
import {ArrowLeft,ChevronUp,Link2} from 'lucide-react';
import type {PublicLibraryBook as Book} from '@/lib/library/models';
import {PublicCover,BookInformation} from '../PublicBookCollection';
import css from './chart.module.css';

export default function Guide({category,books,reading,read,expanded,expand,searchBox,feedback,copy,clear,sort,order,query}:{
 category:string;books:Book[];reading:Book|null;read:(b:Book|null)=>void;expanded:boolean;expand:(open:boolean)=>void;
 searchBox:ReactNode;feedback:ReactNode;copy?:(id?:string)=>void;clear:()=>void;sort:string;order:(s:string)=>void;query:string;
}){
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
 return <aside className={css.guide} data-expanded={expanded} aria-label="藏书图鉴" onKeyDown={e=>{
  if(e.key==='Escape'){if(reading)close();else expand(false);}
 }}>
  <button className={css.handle} aria-expanded={expanded} onClick={()=>expand(!expanded)}>
   {expanded?'返回地图':category||'藏书图鉴'} · {books.length} 本 <ChevronUp size={17}/>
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
  </section>}
 </aside>;
}
