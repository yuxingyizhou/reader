'use client';
import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {LibraryOverview,LibraryBook} from '@/lib/library/models';
import {completionYear,groupBooks,visibleBooks} from '@/lib/library/report';
import {Cover} from '@/components/bookshelf/BookCard';
const ReadingWrappedDialog=lazy(()=>import('./ReadingWrappedDialog'));
import styles from './report.module.css';
import {Distribution} from './Distribution';
type Filter={status?:'want'|'reading'|'read';category?:string;author?:string};
export interface LibraryInsightsProps {userId:string;revision:number;onOpen:(id:string)=>void;onFilter?:(filter:Filter)=>void}
function MiniShelf({title,books,onOpen}:{title:string;books:LibraryBook[];onOpen:(id:string)=>void}){return <section className={styles.shelfSection}><h3>{title}<span>{books.length}</span></h3>{books.length?<div className={styles.miniShelf}>{books.slice(0,8).map(b=><button key={b.id} onClick={()=>onOpen(b.id)} title={`${b.title} · ${b.author}`}><Cover item={b} size="M"/><strong>{b.title}</strong><small>{b.author}</small></button>)}</div>:<p className={styles.muted}>暂无书籍</p>}</section>;}
export default function LibraryInsights({userId,revision,onOpen,onFilter}:LibraryInsightsProps){
 const [snapshot,setSnapshot]=useState<{owner:string;data:LibraryOverview}|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[wrapped,setWrapped]=useState<'library'|'weread'|null>(null);
 useEffect(()=>{let active=true;const abort=new AbortController();setSnapshot(null);setError('');setWrapped(null);libraryApi.overview(abort.signal).then(data=>{if(active)setSnapshot({owner:userId,data});}).catch(()=>{if(active&&!abort.signal.aborted)setError('统计载入失败，请重试。');});return ()=>{active=false;abort.abort();};},[userId,revision,retry]);
 const data=snapshot?.owner===userId?snapshot.data:null;
 const books=useMemo(()=>visibleBooks(data?.books||[]),[data]),read=books.filter(b=>b.status==='read'),rated=read.filter(b=>b.details.rating!==null);
 const yearCounts=new Map<number,number>();for(const b of read){const year=completionYear(b.details.completedDate);if(year!==null)yearCounts.set(year,(yearCounts.get(year)||0)+1);}
 const years=[...yearCounts.keys()].sort((a,b)=>a-b),yearRows=years.length?Array.from({length:years.at(-1)!-years[0]+1},(_,i)=>({label:String(years[0]+i),count:yearCounts.get(years[0]+i)||0})):[];
 const avg=rated.length?rated.reduce((n,b)=>n+b.details.rating!,0)/rated.length:null;
 if(error)return <div role="alert" className={styles.empty}>{error}<button onClick={()=>setRetry(v=>v+1)}>重试</button></div>;
 if(!data)return <p className={styles.empty} role="status">正在统计书库…</p>;
 return <div className={styles.insights}>
  <div className={styles.heading}><h2>阅读统计</h2><button onClick={()=>setWrapped('library')}>年度阅读卡片</button><button onClick={()=>setWrapped('weread')}>微信读书数据</button></div>
  <div className={styles.metrics}>
   {onFilter?<button onClick={()=>onFilter({status:'read'})}><strong>{read.length}</strong><span>已读</span></button>:<div><strong>{read.length}</strong><span>已读</span></div>}
   <div><strong>{read.reduce((n,b)=>n+(b.details.pages||0),0).toLocaleString()}</strong><span>已读书目页数</span><small>{read.filter(b=>b.details.pages===null).length} 本缺页数</small></div>
   <div><strong>{avg===null?'—':avg.toFixed(1)}</strong><span>本人均分</span><small>{rated.length} 本已评分</small></div>
   {onFilter?<button onClick={()=>onFilter({status:'reading'})}><strong>{books.filter(b=>b.status==='reading').length}</strong><span>在读</span></button>:<div><strong>{books.filter(b=>b.status==='reading').length}</strong><span>在读</span></div>}
   {onFilter?<button onClick={()=>onFilter({status:'want'})}><strong>{books.filter(b=>b.status==='want').length}</strong><span>想读</span></button>:<div><strong>{books.filter(b=>b.status==='want').length}</strong><span>想读</span></div>}
  </div>
  <MiniShelf title="正在阅读" books={books.filter(b=>b.status==='reading').sort((a,b)=>(b.lastReadAt||'').localeCompare(a.lastReadAt||''))} onOpen={onOpen}/>
  <MiniShelf title="五星之选" books={books.filter(b=>b.details.rating===5).sort((a,b)=>(b.details.completedDate||'').localeCompare(a.details.completedDate||''))} onOpen={onOpen}/>
  <div className={styles.chartGrid}><div><Distribution title="每年读完" rows={yearRows}/><p className={styles.muted}>{read.filter(b=>completionYear(b.details.completedDate)===null).length} 本已读书籍尚无有效完成日期</p></div><Distribution title="读些什么" rows={groupBooks(read,'category')}/><Distribution title="常读作者" rows={groupBooks(read,'author').slice(0,12)} onSelect={onFilter?(author)=>onFilter({status:'read',author}):undefined}/><Distribution title="本人评分" rows={[1,2,3,4,5].map(rating=>({label:`${rating} 星`,count:read.filter(b=>b.details.rating===rating).length})).concat([{label:'未评分',count:read.filter(b=>b.details.rating===null).length}])}/></div>
  <p className={styles.muted}>统计范围：全部未移除书籍；图表按已读书籍统计，联合作者保留原署名。</p>
  {wrapped&&<Suspense fallback={<p role="status">正在打开年度卡片…</p>}><ReadingWrappedDialog key={userId} initialSource={wrapped} books={books} onClose={()=>setWrapped(null)}/></Suspense>}
 </div>;
}
