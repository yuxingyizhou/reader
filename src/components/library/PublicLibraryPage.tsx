'use client';
import dynamic from 'next/dynamic';
const OwnerTools=dynamic(()=>import('./OwnerTools'),{ssr:false});
import {useEffect,useRef,useState} from 'react';
import type {PublicExhibition,PublicJevResult,PublicLibrary,PublicLibraryBook} from '@/lib/library/models';
import chart from './atlas/chart.module.css';
import {CalendarDays,Star,Search,Share2} from 'lucide-react';
import PublicBookCollection,{PublicBookDetails,PublicCover} from './PublicBookCollection';
import {LibraryAppearance,LibraryFooter} from './LibraryChrome';
import styles from './public.module.css';
import exhibit from './exhibit.module.css';

const sections=[['books','全部藏书'],['exhibitions','主题展览'],['article','文章'],['newsletter','订阅'],['reading','阅读记录']] as const;
export default function PublicLibraryPage(){
 const [owner,setOwner]=useState(false),[liveSlug,setSlug]=useState('');
 const [map,setMap]=useState(false),[failed,setFailed]=useState(false);
 const [data,setData]=useState<PublicLibrary|null>(null),[error,setError]=useState(''),[tab,setTab]=useState('books'),[retry,setRetry]=useState(0),[results,setResults]=useState<PublicLibraryBook[]|null>(null),[searching,setSearching]=useState(false),[searchError,setSearchError]=useState('');const request=useRef<AbortController|null>(null),snapshot=useRef(data);snapshot.current=data;
 useEffect(()=>{
  const abort=new AbortController(),slug=new URLSearchParams(location.search).get('slug');
  request.current?.abort();setSearching(false);setResults(null);setData(null);setError('');
  if(!slug&&new URLSearchParams(location.search).get('preview')==='owner'){
   void import('@/lib/library/api').then(({libraryApi})=>Promise.all([libraryApi.publication(),libraryApi.ownerPreview()])).then(([pub,preview])=>{
    if(abort.signal.aborted)return;
    setOwner(true);setSlug(pub?.enabled?pub.slug:'');setData(preview);
   }).catch(()=>{if(!abort.signal.aborted)setError('预览仅对馆主开放，请登录后重试。');});
   return ()=>abort.abort();
  }
  if(!slug||! /^[a-f0-9-]{36}$/.test(slug)){setError('书库链接无效。');return;}
  void fetch('/api/public/library/'+slug,{signal:abort.signal,cache:'no-store',credentials:'omit'})
   .then(async response=>{if(!response.ok)throw Error(String(response.status));return response.json() as Promise<PublicLibrary>;})
   .then(value=>{if(!abort.signal.aborted)setData(value);})
   .catch(error=>{if(!abort.signal.aborted)setError(error.message==='404'?'这个书库尚未公开或已撤回。':'书库暂时载入失败，请重试。');});
  return()=>{abort.abort();request.current?.abort();};
 },[retry]);
 async function recommend(query:string){if(!data||!query.trim())return;request.current?.abort();const abort=new AbortController();request.current=abort;const current=data;setSearching(true);setSearchError('');setResults(null);try{const slug=new URLSearchParams(location.search).get('slug');const r=await fetch('/api/public/library/'+encodeURIComponent(slug||'')+'/recommend',{method:'POST',credentials:'omit',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({query:query.trim()}),signal:abort.signal});if(!r.ok)throw Error(String(r.status));const value=await r.json() as PublicJevResult;if(abort.signal.aborted||snapshot.current!==current)return;if(value.publicationRevision!==current.publicationRevision)throw Error('STALE');setResults(value.results.map(x=>current.books[x.index]).filter(Boolean));}catch(e){if(!abort.signal.aborted)setSearchError(e instanceof Error&&e.message==='STALE'?'书库已经更新，请重新载入后推荐。':'推荐暂不可用，可能已关闭或今日额度已用完。仍可使用书籍搜索。');}finally{if(!abort.signal.aborted)setSearching(false);}}
 function clearTopic(){
  request.current?.abort();setSearching(false);setResults(null);setSearchError('');
 }
 const scrollByTab=useRef<Record<string,number>>({});
 const [featured,setFeatured]=useState<{book:PublicLibraryBook;exhibition?:PublicExhibition;fromCatalog?:boolean}|null>(null);
 const [directBook,setDirectBook]=useState('');
 const [exhibitionId,setExhibitionId]=useState('');
 const [notice,setNotice]=useState('');
 const catalogFocus=useRef(false),exhibitionFocus=useRef(false);
 const exhibitionHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{
  function restore(){
   const params=new URLSearchParams(location.search),requested=params.get('tab');
   let preference=null;
   try{preference=localStorage.getItem('reader:atlas');}catch{}
   setMap(params.has('atlas')?params.get('atlas')==='1':!params.has('view')&&!params.has('page')&&!params.has('book')&&(preference==='1'||(preference!=='0'&&!matchMedia('(max-width: 700px), (prefers-reduced-motion: reduce)').matches))&&!!window.WebGL2RenderingContext);
   setTab(({articles:'article',newsletters:'newsletter'} as Record<string,string>)[requested||'']||requested||'');
   clearTopic();setExhibitionId(params.get('exhibit')||'');setDirectBook(params.get('book')||'');setFeatured(null);
  }
  restore();window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[]);
 const available=sections.filter(([id])=>id==='books'?Boolean(data?.books.length):id==='exhibitions'?!!data?.exhibitions?.length:id==='reading'?!!data?.reading:data?.content.some(item=>item.kind===id));
 const activeTab=available.some(([id])=>id===tab)?tab:available[0]?.[0]||'books';
 useEffect(()=>{
  if(catalogFocus.current&&activeTab==='books'){
   catalogFocus.current=false;
   document.getElementById('public-catalog-search')?.focus();
   return;
  }
  const offset=scrollByTab.current[activeTab];
  if(offset===undefined)return;
  const frame=requestAnimationFrame(()=>window.scrollTo(0,offset));
  return ()=>cancelAnimationFrame(frame);
 },[activeTab]);
 useEffect(()=>{
  if(!exhibitionFocus.current||activeTab!=='exhibitions'||!exhibitionHeading.current)return;
  exhibitionFocus.current=false;
  exhibitionHeading.current.focus({preventScroll:true});exhibitionHeading.current.scrollIntoView({block:'start'});
 },[activeTab,exhibitionId]);
 function choose(next:string){
  if(next===activeTab)return;
  scrollByTab.current[activeTab]=window.scrollY;
  const url=new URL(location.href);url.searchParams.set('tab',next);
  history.pushState(null,'',url);setTab(next);
 }
 function mode(enabled:boolean,replace=false){
  choose('books');setMap(enabled);
  if(!replace)try{localStorage.setItem('reader:atlas',enabled?'1':'0');}catch{}
  const url=new URL(location.href);url.searchParams.set('atlas',enabled?'1':'0');
  if(!replace&&activeTab==='books'&&map!==enabled)history.pushState(null,'',url);
  else history.replaceState(null,'',url);
 }
 function showCatalog(){if(activeTab!=='books'){catalogFocus.current=true;choose('books');}}
 function showExhibition(id:string){
  exhibitionFocus.current=true;
  choose('exhibitions');
  const url=new URL(location.href);url.searchParams.set('exhibit',id);history.replaceState(null,'',url);
  if(exhibitionId===id&&activeTab==='exhibitions'){exhibitionHeading.current?.focus();exhibitionFocus.current=false;}
  setExhibitionId(id);
 }
 function closeBook(){
  setFeatured(null);
  if(!directBook)return;
  const url=new URL(location.href);url.searchParams.delete('book');history.replaceState(null,'',url);setDirectBook('');
 }
 async function copyBookLink(bookId?:string){
  const url=new URL('/shelf-public',location.origin);
  if(owner&&!liveSlug){setNotice('仅自己可见，请先发布。');return;}
  url.searchParams.set('slug',liveSlug||new URLSearchParams(location.search).get('slug')||'');
  if(bookId)url.searchParams.set('book',bookId);
  window.setTimeout(()=>setNotice(''),3000);
  try{await navigator.clipboard.writeText(url.href);setNotice('链接已复制。');}
  catch{setNotice('复制失败，请重试。');}
 }
 const items=data?.content.filter(item=>item.kind===activeTab)||[];
 const title=data?.profile?.displayTitle||'思想地理 · 晴日群岛';
 const byId=new Map(data?.books.flatMap(book=>book.publicId?[[book.publicId,book] as const]:[])||[]);
 const exhibitions=data?.exhibitions||[];
 const currentExhibition=exhibitions.find(list=>list.id===exhibitionId);
 const linked=byId.get(directBook);
 const detail=featured|| (linked&&!map?{book:linked,exhibition:undefined,fromCatalog:false}:null);
 const selectedId=detail?.book.publicId;
 const route=detail?.exhibition;
 const nextBook=route&&selectedId?byId.get(route.books[route.books.findIndex(item=>item.bookId===selectedId)+1]?.bookId):undefined;
 const note=route?route.books.find(item=>item.bookId===selectedId)?.note:exhibitions.flatMap(list=>list.books).find(item=>item.bookId===selectedId&&item.note)?.note;
 const related=detail?(data?.books||[]).filter(book=>book!==detail.book&&((book.author&&book.author===detail.book.author)||(book.category&&book.category===detail.book.category))).slice(0,3):[];
 function openBook(book:PublicLibraryBook,exhibition?:PublicExhibition,fromCatalog=false){setNotice('');setFeatured({book,exhibition,fromCatalog});}
 const exploring=Boolean(data?.books.length&&map&&!failed&&activeTab==='books');
 function search(){
  document.dispatchEvent(new Event('atlas-search'));
 }
 return <main data-exploring={exploring} className={exploring?undefined:`${styles.page} ${exhibit.page}`} data-mode="library">
  {owner&&<OwnerTools live={!!liveSlug} refresh={()=>setRetry(i=>i+1)}/>}
  {exploring?<header className={chart.bar}>
   <a href="/" title={title}>{title}</a>
   <nav aria-label="公开内容"><button aria-pressed="true" onClick={()=>mode(true)}>探索地图</button><button onClick={()=>mode(false)}>全部藏书</button>{!!data?.exhibitions?.length&&<button onClick={()=>choose('exhibitions')}>主题展览</button>}</nav>
   <div><button title="搜索" aria-label="搜索" onClick={search}><Search/></button><button title="复制书库链接" aria-label="复制书库链接" onClick={()=>void copyBookLink()}><Share2/></button></div>
  </header>:<header className={exhibit.masthead}><a href="/" className={exhibit.brand}>朝生暮死</a><div className={styles.headerActions}>{data&&<button className="quiet-link" onClick={()=>void copyBookLink()}>复制书库链接</button>}<LibraryAppearance/></div></header>}
  {notice&&!detail&&<p role="status" className={exploring?chart.toast:undefined}>{notice}</p>}
  {!exploring&&<>
  <section className={exhibit.catalogHeader} aria-labelledby="public-library-title">
   <div className={exhibit.heading}>
    <div className={exhibit.identity}>
     {data?.profile?.avatar?<img className={exhibit.portrait} src={data.profile.avatar} alt="馆主头像" width={76} height={76}/>:
      <span className={exhibit.monogram} aria-hidden="true">{[...title.trim()][0]||'阅'}</span>}
     <h1 id="public-library-title">{title}</h1>
    </div>
    {!!data?.books.length&&<p>{data.books.length} 本藏书</p>}
    {data?.profile?.bio&&<details><summary>书库简介</summary><p>{data.profile.bio}</p></details>}
   </div>
   {data&&!!available.length&&<nav className={exhibit.tabs} aria-label="公开内容">
     {data.books.length>0&&!failed&&<button aria-pressed={activeTab==='books'&&map} onClick={()=>mode(true)}>探索地图</button>}
     {available.map(([id,name])=><button key={id} aria-pressed={activeTab===id&&(id!=='books'||!map)} onClick={()=>id==='books'?mode(false):choose(id)}>{name}</button>)}</nav>}
  </section>
  {!!data?.profile?.links.length&&<div className={styles.links}>{data.profile.links.map(url=><a key={url} href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname}</a>)}</div>}
  </>}
  <div id="public-collection" className={exploring?chart.body:exhibit.collection}>
  {error?<p role="alert">{error} {error==='书库暂时载入失败，请重试。'&&<button onClick={()=>setRetry(v=>v+1)}>重试</button>}</p>:!data?<p role="status">正在打开书库…</p>:<>
   {directBook&&!linked&&<p role="alert">这本书已不在公开书库。 <button onClick={closeBook}>返回书库</button></p>}
    <section hidden={activeTab!=='books'}>
     {failed&&<p role="status">地图暂不可用，已切换到目录。</p>}
    <PublicBookCollection onMap={failed?undefined:()=>mode(true)} sourceBooks={data.books} copyBook={copyBookLink} atlas={map&&activeTab==='books'&&!failed} onMapError={()=>{setFailed(true);mode(false,true);}} key={retry} books={results||data.books} onOpen={book=>openBook(book,undefined,true)} onFind={showCatalog}
     topicSearch={data.recommendationEnabled?{active:results!==null,busy:searching,submit:query=>void recommend(query),clear:clearTopic}:undefined}
     searchFeedback={<>
      {searching&&<p role="status">正在按主题查找… <button className="quiet-link" onClick={clearTopic}>取消</button></p>}
      {searchError&&<p role="alert">{searchError} <button className="quiet-link" onClick={clearTopic}>按关键词查找</button></p>}
      {results&&<p role="status">主题搜索 · {results.length} 本 <button className="quiet-link" onClick={clearTopic}>按关键词查找</button></p>}
     </>}/>
   </section>
   {activeTab==='exhibitions'&&exhibitions.length?<section className={exhibit.themes}>
    <h2 ref={exhibitionHeading} tabIndex={-1}>{currentExhibition?.title||'主题展览'}</h2>
    {currentExhibition?<><button className="quiet-link" onClick={()=>{const url=new URL(location.href);url.searchParams.delete('exhibit');history.replaceState(null,'',url);setExhibitionId('');}}>全部展览</button>
     <ol>{currentExhibition.books.map(item=>{const book=byId.get(item.bookId);return book&&<li key={item.bookId}>
      <button className="quiet-link" onClick={event=>{event.currentTarget.focus({preventScroll:true});openBook(book,currentExhibition);}}>{book.title}</button>{item.note&&<p>{item.note}</p>}
     </li>;})}</ol>
    </>:<div className={exhibit.themeGrid}>{exhibitions.map(list=><button key={list.id} onClick={()=>showExhibition(list.id)}>
     <span className={exhibit.themeCovers}>{list.books.slice(0,3).map(item=>{const book=byId.get(item.bookId);return book&&<PublicCover key={item.bookId} book={book} decorative/>;})}</span>
     <strong>{list.title}</strong><small>{list.books.length} 本</small>
    </button>)}</div>}
   </section>:activeTab==='reading'&&data.reading?<PublicReading data={data} onOpen={openBook}/>:
    activeTab!=='books'&&(items.length?<div className={styles.list}>{items.map((item,index)=><article key={index}><h2>{item.title}</h2><p>{item.author}</p>{item.category&&<p>{item.category}</p>}{!!item.tags?.length&&<p>{item.tags.join(' · ')}</p>}</article>)}</div>:<p>暂无公开{activeTab==='article'?'文章':activeTab==='reading'?'阅读记录':'订阅'}。 {available[0]&&<button onClick={()=>choose(available[0][0])}>返回{available[0][1]}</button>}</p>)}
  </>}
  </div>
  {detail&&<PublicBookDetails book={detail.book} onClose={closeBook} note={note} related={related} completionLabel={detail.fromCatalog?'返回搜索结果':undefined} onRelated={book=>openBook(book,undefined,detail.fromCatalog)}
   actions={<>
    {selectedId&&<button className="quiet-link" onClick={()=>void copyBookLink(selectedId)}>复制此书链接</button>}
    {route&&(nextBook?<button className="button secondary" onClick={()=>openBook(nextBook,route)}>本展下一本</button>:<button className="button secondary" onClick={()=>{closeBook();showExhibition(route.id);}}>返回本展</button>)}
    {notice&&<span role="status">{notice}</span>}
   </>}/>}
  {!exploring&&<LibraryFooter/>}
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
