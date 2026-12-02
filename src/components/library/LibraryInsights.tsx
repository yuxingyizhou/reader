'use client';
import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {LibraryOverview,LibraryBook} from '@/lib/library/models';
import {completionYear,groupBooks,visibleBooks} from '@/lib/library/report';
import Dialog from '../bookshelf/Dialog';
import {Cover} from '@/components/bookshelf/BookCard';
const ReadingWrappedDialog=lazy(()=>import('./ReadingWrappedDialog'));
import styles from './report.module.css';
import {Distribution} from './Distribution';
export interface LibraryInsightsProps {userId:string;revision:number;onOpen:(id:string,isCurrent:()=>boolean)=>Promise<void>}
type ListFilter={kind:'status';value:LibraryBook['status']}|{kind:'rating'}|{kind:'author';value:string};
const statusLabel={read:'已读',reading:'在读',want:'想读'};
function MiniShelf({title,books,onOpen,onAll,status}:{title:string;books:LibraryBook[];onOpen:(id:string)=>void;onAll:()=>void;status:(id:string)=>React.ReactNode}){
 return <section className={styles.shelfSection}>
  <header className={styles.sectionHeader}><h3>{title}<span>{books.length}</span></h3>{!!books.length&&<button className="quiet-link" onClick={onAll}>查看全部 {books.length} 本</button>}</header>
  {books.length?<div className={styles.miniShelf}>{books.slice(0,8).map(book=><div key={book.id}><button onClick={()=>onOpen(book.id)} title={book.title+' · '+book.author}><Cover item={{...book,status:undefined}} size="M"/><strong>{book.title}</strong><small>{book.author}</small></button>{status(book.id)}</div>)}</div>:<p className={styles.muted}>暂无书籍</p>}
 </section>;
}
export default function LibraryInsights({userId,revision,onOpen}:LibraryInsightsProps){
 const [filter,setFilter]=useState<ListFilter|null>(null),[allAuthors,setAllAuthors]=useState(false);
 const ticket=useRef(0);
 const [opening,setOpening]=useState<{id:string;failed:boolean}|null>(null);
 useEffect(()=>()=>{ticket.current++;},[]);
 async function open(id:string){
  const current=++ticket.current;
  setOpening({id,failed:false});
  try{await onOpen(id,()=>ticket.current===current);if(ticket.current===current)setOpening(null);}
  catch{if(ticket.current===current)setOpening({id,failed:true});}
 }
 function closeList(){ticket.current++;setOpening(null);setFilter(null);}
 function detailStatus(id:string){
  if(opening?.id!==id)return null;
  return opening.failed?<div role="alert">详情载入失败。 <button className="quiet-link" onClick={event=>{const trigger=event.currentTarget.parentElement?.previousElementSibling;if(trigger instanceof HTMLElement)trigger.focus();void open(id);}}>重试此书</button></div>:<small role="status">正在载入详情…</small>;
 }
 const [snapshot,setSnapshot]=useState<{owner:string;data:LibraryOverview}|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[wrapped,setWrapped]=useState<'library'|'weread'|null>(null);
 useEffect(()=>{let active=true;const abort=new AbortController();setSnapshot(null);setError('');setWrapped(null);libraryApi.overview(abort.signal).then(data=>{if(active)setSnapshot({owner:userId,data});}).catch(()=>{if(active&&!abort.signal.aborted)setError('统计载入失败，请重试。');});return ()=>{active=false;abort.abort();};},[userId,revision,retry]);
 const data=snapshot?.owner===userId?snapshot.data:null;
 const books=useMemo(()=>visibleBooks(data?.books||[]),[data]),read=books.filter(b=>b.status==='read'),rated=read.filter(b=>b.details.rating!==null);
 const yearCounts=new Map<number,number>();for(const b of read){const year=completionYear(b.details.completedDate);if(year!==null)yearCounts.set(year,(yearCounts.get(year)||0)+1);}
 const years=[...yearCounts.keys()].sort((a,b)=>a-b),yearRows=years.length?Array.from({length:years.at(-1)!-years[0]+1},(_,i)=>({label:String(years[0]+i),count:yearCounts.get(years[0]+i)||0})):[];
 const avg=rated.length?rated.reduce((n,b)=>n+b.details.rating!,0)/rated.length:null;
 if(error)return <div role="alert" className={styles.empty}>{error}<button onClick={()=>setRetry(v=>v+1)}>重试</button></div>;
 if(!data)return <p className={styles.empty} role="status">正在统计书库…</p>;
 const reading=books.filter(book=>book.status==='reading').sort((a,b)=>(b.lastReadAt||'').localeCompare(a.lastReadAt||''));
 const fiveStars=books.filter(book=>book.details.rating===5).sort((a,b)=>(b.details.completedDate||'').localeCompare(a.details.completedDate||''));
 const knownPages=read.filter(book=>book.details.pages!==null);
 const undated=read.length-[...yearCounts.values()].reduce((sum,count)=>sum+count,0);
 const authors=groupBooks(read,'author'),categories=groupBooks(read,'category');
 const title=!filter?'':filter.kind==='rating'?'五星之选':filter.kind==='author'?filter.value:statusLabel[filter.value];
 const list=!filter?[]:filter.kind==='rating'?fiveStars:filter.kind==='author'?read.filter(book=>(book.author.trim()||'未知作者')===filter.value):
  filter.value==='reading'?reading:books.filter(book=>book.status===filter.value);
 return <div className={styles.insights}>
  <div className={styles.heading}><h2>阅读统计</h2><button onClick={()=>setWrapped('library')}>年度报告</button></div>
  <div className={styles.metrics}>
   {(['read','reading','want'] as const).map(status=><button key={status} onClick={()=>setFilter({kind:'status',value:status})}><strong>{books.filter(book=>book.status===status).length}</strong><span>{statusLabel[status]}</span></button>)}
   <div><strong>{knownPages.length?knownPages.reduce((sum,book)=>sum+(book.details.pages||0),0).toLocaleString():'—'}</strong><span>已知书目页数</span><small>{knownPages.length?knownPages.length+' 本有记录':'尚无页数记录'}</small></div>
   <div><strong>{avg===null?'—':avg.toFixed(1)}</strong><span>本人均分</span><small>{rated.length} 本已评分</small></div>
  </div>
  <MiniShelf title="正在阅读" books={reading} onOpen={open} status={id=>!filter&&detailStatus(id)} onAll={()=>setFilter({kind:'status',value:'reading'})}/>
  <MiniShelf title="五星之选" books={fiveStars} onOpen={open} status={id=>!filter&&detailStatus(id)} onAll={()=>setFilter({kind:'rating'})}/>
  <div className={styles.chartGrid}>
   <div>{yearRows.length?<Distribution title="每年读完" rows={yearRows}/>:<h3>每年读完</h3>}{undated>0&&<p className={styles.muted}>{undated} 本待补完成日期</p>}</div>
   {categories.length===1&&categories[0].label==='未分类'?<div><h3>读些什么</h3><p>未分类 · {categories[0].count} 本</p></div>:<Distribution title="读些什么" rows={categories}/>}
   <div><Distribution title="常读作者" rows={allAuthors?authors:authors.slice(0,5)} onSelect={author=>setFilter({kind:'author',value:author})}/>
    {authors.length>5&&<button className="quiet-link" aria-expanded={allAuthors} onClick={()=>setAllAuthors(!allAuthors)}>{allAuthors?'收起':'展开其余作者'}</button>}
   </div>
   <Distribution title="本人评分" rows={[5,4,3,2,1].map(rating=>({label:rating+' 星',count:read.filter(book=>book.details.rating===rating).length})).concat([{label:'未评分',count:read.filter(book=>book.details.rating===null).length}])}/>
  </div>
  {filter&&<Dialog label={title} onClose={closeList} header={<h2>{title} · {list.length} 本</h2>} footer={<button className="button secondary" onClick={closeList}>返回阅读统计</button>}>
   {list.length?<ul className={styles.fullList}>{list.map(book=><li key={book.id}><button onClick={()=>void open(book.id)}><Cover item={{...book,status:undefined}} size="M"/><span><strong>{book.title}</strong><small>{book.author}</small></span></button>{detailStatus(book.id)}</li>)}</ul>:<p>暂无书籍。</p>}
  </Dialog>}
  {wrapped&&<Suspense fallback={<p role="status">正在打开年度报告…</p>}><ReadingWrappedDialog key={userId} initialSource={wrapped} books={books} onClose={()=>setWrapped(null)}/></Suspense>}
 </div>;
}
