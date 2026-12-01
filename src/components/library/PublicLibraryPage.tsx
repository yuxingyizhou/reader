'use client';
import {useEffect,useRef,useState} from 'react';
import type {PublicJevResult,PublicLibrary,PublicLibraryBook} from '@/lib/library/models';
import {ArrowDown,BookOpen,CalendarDays,Star} from 'lucide-react';
import PublicBookCollection,{PublicBookDetails,PublicCover} from './PublicBookCollection';
import {LibraryAppearance,LibraryFooter} from './LibraryChrome';
import styles from './public.module.css';
import exhibit from './exhibit.module.css';

const sections=[['books','书籍'],['article','文章'],['newsletter','订阅'],['reading','阅读记录']] as const;
export default function PublicLibraryPage(){
 const [data,setData]=useState<PublicLibrary|null>(null),[error,setError]=useState(''),[tab,setTab]=useState('books'),[retry,setRetry]=useState(0),[query,setQuery]=useState(''),[results,setResults]=useState<PublicLibraryBook[]|null>(null),[searching,setSearching]=useState(false),[searchError,setSearchError]=useState('');const request=useRef<AbortController|null>(null),snapshot=useRef(data);snapshot.current=data;
 useEffect(()=>{const abort=new AbortController();const slug=new URLSearchParams(location.search).get('slug');request.current?.abort();setSearching(false);setResults(null);setData(null);setError('');if(!slug||! /^[a-f0-9-]{36}$/.test(slug)){setError('书库链接无效。');return;}void fetch('/api/public/library/'+slug,{signal:abort.signal,cache:'no-store',credentials:'omit'}).then(async r=>{if(!r.ok)throw Error('NOT_AVAILABLE');return r.json() as Promise<PublicLibrary>;}).then(d=>{if(!abort.signal.aborted)setData(d);}).catch(()=>{if(!abort.signal.aborted)setError('这个书库尚未公开或已撤回。');});return()=>{abort.abort();request.current?.abort();};},[retry]);
 async function recommend(){if(!data||!query.trim())return;request.current?.abort();const abort=new AbortController();request.current=abort;const current=data;setSearching(true);setSearchError('');setResults(null);try{const slug=new URLSearchParams(location.search).get('slug');const r=await fetch('/api/public/library/'+encodeURIComponent(slug||'')+'/recommend',{method:'POST',credentials:'omit',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({query:query.trim()}),signal:abort.signal});if(!r.ok)throw Error(String(r.status));const value=await r.json() as PublicJevResult;if(abort.signal.aborted||snapshot.current!==current)return;if(value.publicationRevision!==current.publicationRevision)throw Error('STALE');setResults(value.results.map(x=>current.books[x.index]).filter(Boolean));}catch(e){if(!abort.signal.aborted)setSearchError(e instanceof Error&&e.message==='STALE'?'书库已经更新，请重新载入后推荐。':'推荐暂不可用，可能已关闭或今日额度已用完。仍可使用书籍搜索。');}finally{if(!abort.signal.aborted)setSearching(false);}}
 const scrollByTab=useRef<Record<string,number>>({});
 const [featured,setFeatured]=useState<PublicLibraryBook|null>(null);
 useEffect(()=>{
  function restore(){
   const requested=new URLSearchParams(location.search).get('tab');
   setTab(({articles:'article',newsletters:'newsletter'} as Record<string,string>)[requested||'']||requested||'');
  }
  restore();window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[]);
 const available=sections.filter(([id])=>id==='books'?Boolean(data?.books.length):id==='reading'?!!data?.reading:data?.content.some(item=>item.kind===id));
 const activeTab=sections.some(([id])=>id===tab)?tab:available[0]?.[0]||'books';
 useEffect(()=>{
  const offset=scrollByTab.current[activeTab];
  if(offset===undefined)return;
  const frame=requestAnimationFrame(()=>window.scrollTo(0,offset));
  return ()=>cancelAnimationFrame(frame);
 },[activeTab]);
 function choose(next:string){
  if(next===activeTab)return;
  scrollByTab.current[activeTab]=window.scrollY;
  const url=new URL(location.href);url.searchParams.set('tab',next);
  history.pushState(null,'',url);setTab(next);
 }
 const items=data?.content.filter(item=>item.kind===activeTab)||[];
 const title=data?.profile?.displayTitle||'公开书库';
 return <main className={`${styles.page} ${exhibit.page}`} data-mode="library">
  <header className={exhibit.masthead}><a href="/" className={exhibit.brand}>朝生暮死</a><div className={styles.headerActions}><a href="/bookshelf">我的书架</a><LibraryAppearance/></div></header>
  <section className={exhibit.hero} aria-labelledby="public-library-title">
   <div className={exhibit.heading}>
    <h1 id="public-library-title">{title}</h1>
    {data?.profile?.bio&&<p>{data.profile.bio}</p>}
    {data&&<a href="#public-collection" className={exhibit.explore}><BookOpen size={18} aria-hidden="true"/>{data.books.length?data.books.length+' 本书':'浏览书库'}<ArrowDown size={16} aria-hidden="true"/></a>}
   </div>
   {!!data?.books.length&&<div className={exhibit.display} aria-hidden="true">
    {data.books.slice(0,3).map((book,index)=><div key={index} className={exhibit.displayBook}><PublicCover book={book} decorative/></div>)}
   </div>}
  </section>
  {!!data?.profile?.links.length&&<div className={styles.links}>{data.profile.links.map(url=><a key={url} href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname}</a>)}</div>}
  <div id="public-collection" className={exhibit.collection}>
  {error?<p role="alert">{error} <button onClick={()=>setRetry(v=>v+1)}>重新载入</button></p>:!data?<p role="status">正在打开书库…</p>:<>
   {!!available.length&&<nav className={exhibit.tabs} aria-label="公开内容">{available.map(([id,name])=><button key={id} aria-pressed={activeTab===id} onClick={()=>choose(id)}>{name}</button>)}</nav>}
   <section hidden={activeTab!=='books'}>
    {data.recommendationEnabled&&<details><summary>向书库提问</summary><form className={styles.filters} onSubmit={event=>{event.preventDefault();void recommend();}}>
     <input aria-label="向 Jev 寻书" placeholder="想读一本怎样的书？" value={query} maxLength={500} onChange={event=>{request.current?.abort();setSearching(false);setResults(null);setSearchError('');setQuery(event.target.value);}}/>
     <button className="button primary" disabled={searching||!query.trim()}>Jev 推荐</button>
     {searching&&<button type="button" onClick={()=>{request.current?.abort();setSearching(false);}}>取消</button>}
     {results&&<button type="button" onClick={()=>{setResults(null);setQuery('');}}>显示全部书籍</button>}
    </form></details>}
    {searching&&<p role="status">正在推荐…</p>}{searchError&&<p role="alert">{searchError} <button onClick={()=>setRetry(v=>v+1)}>重新载入</button></p>}
    {results&&<p role="status">推荐结果</p>}
    <PublicBookCollection key={retry+':'+(results?'recommended':'all')} books={results||data.books}/>
   </section>
   {activeTab==='reading'&&data.reading?<PublicReading data={data} onOpen={setFeatured}/>:
    activeTab!=='books'&&(items.length?<div className={styles.list}>{items.map((item,index)=><article key={index}><h2>{item.title}</h2><p>{item.author}</p>{item.category&&<p>{item.category}</p>}{!!item.tags?.length&&<p>{item.tags.join(' · ')}</p>}</article>)}</div>:<p>暂无公开{activeTab==='article'?'文章':activeTab==='reading'?'阅读记录':'订阅'}。 {available[0]&&<button onClick={()=>choose(available[0][0])}>返回{available[0][1]}</button>}</p>)}
  </>}
  </div>
  {featured&&<PublicBookDetails book={featured} onClose={()=>setFeatured(null)}/>}
  <LibraryFooter/>
 </main>;
}


function PublicReading({data,onOpen}:{data:PublicLibrary;onOpen:(book:PublicLibraryBook)=>void}){
 const reading=data.reading;
 if(!reading)return null;
 const stars=reading.fiveStarBookIndexes.map(index=>data.books[index]).filter(Boolean);
 const max=Math.max(1,...reading.years.map(year=>year.count));
 return <div className={exhibit.reading}>
  <section>
   <h2><Star size={19} aria-hidden="true"/>五星之选</h2>
   {stars.length?<div className={exhibit.favorites}>{stars.map((book,index)=><button key={index} onClick={()=>onOpen(book)}>
    <PublicCover book={book} decorative/><span>{book.title}</span>
   </button>)}</div>:<p>暂无五星书籍。</p>}
  </section>
  <section>
   <h2><CalendarDays size={19} aria-hidden="true"/>年度阅读</h2>
   {reading.years.length?<ol className={exhibit.years}>{reading.years.map(({year,count})=><li key={year}>
    <span>{year}</span><meter min={0} max={max} value={count} aria-hidden="true"/><strong>{count} 本</strong>
   </li>)}</ol>:<p>暂无可按年汇总的书目。</p>}
  </section>
 </div>;
}
