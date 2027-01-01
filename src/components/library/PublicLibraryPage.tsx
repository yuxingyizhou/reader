'use client';
import {useLibraryRoute} from './useLibraryRoute';
import {mapCategory} from './atlas/regions';
import dynamic from 'next/dynamic';
const OwnerTools=dynamic(()=>import('./OwnerTools'),{ssr:false});
import {useEffect,useRef,useState} from 'react';
import type {PublicExhibition,PublicJevResult,PublicLibrary,PublicLibraryBook} from '@/lib/library/models';
import chart from './atlas/chart.module.css';
import v from './museum.module.css';
import {Insights,Subscriptions} from './MuseumPanels';
import {Map as MapIcon,Search,Share2} from 'lucide-react';
import PublicBookCollection,{PublicBookDetails,PublicCover} from './PublicBookCollection';
import {LibraryAppearance,LibraryFooter} from './LibraryChrome';
import styles from './public.module.css';
import exhibit from './exhibit.module.css';

export default function PublicLibraryPage(){
 const [owner,setOwner]=useState(false),[liveSlug,setSlug]=useState('');
 const [failed,setFailed]=useState(false);
 const [data,setData]=useState<PublicLibrary|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[searching,setSearching]=useState(false),[searchError,setSearchError]=useState('');const request=useRef<AbortController|null>(null),snapshot=useRef(data);snapshot.current=data;
 useEffect(()=>{
  const abort=new AbortController(),slug=new URLSearchParams(location.search).get('slug');
  request.current?.abort();setSearching(false);setData(null);setError('');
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
 async function recommend(query:string){if(!data||!query.trim())return;request.current?.abort();const abort=new AbortController();request.current=abort;const current=data;setSearching(true);setSearchError('');try{const slug=new URLSearchParams(location.search).get('slug');const r=await fetch('/api/public/library/'+encodeURIComponent(slug||'')+'/recommend',{method:'POST',credentials:'omit',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({query:query.trim()}),signal:abort.signal});if(!r.ok)throw Error(String(r.status));const value=await r.json() as PublicJevResult;if(abort.signal.aborted||snapshot.current!==current)return;if(value.publicationRevision!==current.publicationRevision)throw Error('STALE');navigate({searchMode:'jev'},false,{slug:slug||'',revision:current.publicationRevision,q:new URLSearchParams(location.search).get('q')||'',indexes:value.results.map(x=>x.index)});}catch(e){if(!abort.signal.aborted)setSearchError(e instanceof Error&&e.message==='STALE'?'书库已经更新，请重新载入后推荐。':'推荐暂不可用，可能已关闭或今日额度已用完。仍可使用书籍搜索。');}finally{if(!abort.signal.aborted)setSearching(false);}}
 function clearTopic(){
  if(history.state?.readerTopic||params.has('searchMode'))navigate({searchMode:null},false,null);
  request.current?.abort();setSearching(false);setSearchError('');
 }
 const scrollByTab=useRef<Record<string,number>>({});
 const [featured,setFeatured]=useState<{book:PublicLibraryBook;exhibition?:PublicExhibition;fromCatalog?:boolean}|null>(null);
 const {params,navigate,results,returnTo}=useLibraryRoute(data);
 const requested=params.get('tab')||'books',tab=({articles:'newsletter',article:'newsletter',newsletters:'newsletter'} as Record<string,string>)[requested]||requested;
 const map=params.get('atlas')==='1'&&!failed,directBook=params.get('book')||'',exhibitionId=params.get('exhibit')||'';
 const [notice,setNotice]=useState('');
 const catalogFocus=useRef(false),exhibitionFocus=useRef(false);
 const exhibitionHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{
  function cancel(){request.current?.abort();setSearching(false);setSearchError('');setFeatured(null);}
  window.addEventListener('popstate',cancel);
  return ()=>window.removeEventListener('popstate',cancel);
 },[]);
 const activeTab=['newsletter','reading','exhibitions'].includes(tab)?tab:'books';
 const section=activeTab==='books'&&map?'atlas':activeTab;
 const header=useRef<HTMLElement>(null);
 useEffect(()=>{
  const head=header.current;if(!head)return;
  const observer=new ResizeObserver(()=>head.parentElement?.style.setProperty('--mast',head.offsetHeight+'px'));
  observer.observe(head);return ()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  if(catalogFocus.current&&activeTab==='books'){
   catalogFocus.current=false;
   document.getElementById('public-catalog-search')?.focus();
   return;
  }
  if(section==='newsletter'&&['article','articles'].includes(requested)){
   const frame=requestAnimationFrame(()=>document.getElementById('articles')?.scrollIntoView());
   return ()=>cancelAnimationFrame(frame);
  }
  const offset=scrollByTab.current[section];
  if(offset===undefined&&section==='books')return;
  const frame=requestAnimationFrame(()=>window.scrollTo(0,offset||0));
  return ()=>cancelAnimationFrame(frame);
 },[section,requested,!!data]);
 useEffect(()=>{
  if(!exhibitionFocus.current||activeTab!=='exhibitions'||!exhibitionHeading.current)return;
  exhibitionFocus.current=false;
  exhibitionHeading.current.focus({preventScroll:true});exhibitionHeading.current.scrollIntoView({block:'start'});
 },[activeTab,exhibitionId]);
 function choose(next:string){
  if(next===activeTab)return;
  request.current?.abort();setSearching(false);setSearchError('');
  scrollByTab.current[section]=window.scrollY;
  navigate({tab:next,book:null});
 }
 function mode(enabled:boolean,replace=false){
  request.current?.abort();setSearching(false);setSearchError('');
  scrollByTab.current[section]=window.scrollY;
  if(!enabled&&exploring&&returnTo&&directBook){history.back();return;}
  navigate({atlas:Number(enabled),tab:'books',book:replace?directBook:null},!replace);
 }
 function showCatalog(){if(activeTab!=='books'){catalogFocus.current=true;mode(false);}}
 function showExhibition(id:string){
  exhibitionFocus.current=true;
  navigate({tab:'exhibitions',exhibit:id,book:null});
 }
 function closeBook(){
  setFeatured(null);
  if(!directBook)return;
  if(returnTo)history.back();
  else navigate({book:null,atlas:0,tab:'books'},false);
 }
 function locateBook(book:PublicLibraryBook){
  if(!book.publicId)return;
  scrollByTab.current[section]=window.scrollY;
  navigate({atlas:1,tab:'books',book:book.publicId,category:mapCategory(book),status:null,rating:null,page:null,q:null,searchMode:null},!directBook,null);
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

 const title=data?.profile?.displayTitle||'思想地理 · 晴日群岛';
 const byId=new Map(data?.books.flatMap(book=>book.publicId?[[book.publicId,book] as const]:[])||[]);
 const exhibitions=data?.exhibitions||[];
 const currentExhibition=exhibitions.find(list=>list.id===exhibitionId);
 const linked=byId.get(directBook);
 const detail=featured|| (linked&&(!map||activeTab!=='books')?{book:linked,exhibition:activeTab==='exhibitions'?currentExhibition:undefined,fromCatalog:activeTab==='books'}:null);
 const selectedId=detail?.book.publicId;
 const route=detail?.exhibition;
 const nextBook=route&&selectedId?byId.get(route.books[route.books.findIndex(item=>item.bookId===selectedId)+1]?.bookId):undefined;
 const note=route?route.books.find(item=>item.bookId===selectedId)?.note:exhibitions.flatMap(list=>list.books).find(item=>item.bookId===selectedId&&item.note)?.note;
 const related=detail?(data?.books||[]).filter(book=>book!==detail.book&&((book.author&&book.author===detail.book.author)||(book.category&&book.category===detail.book.category))).slice(0,3):[];
 function openBook(book:PublicLibraryBook,exhibition?:PublicExhibition,fromCatalog=false){setNotice('');if(book.publicId){navigate({book:book.publicId},!directBook);return;}setFeatured({book,exhibition,fromCatalog});}
 const exploring=Boolean(data?.books.length&&map&&!failed&&activeTab==='books');
 function filter(values:Record<string,string>){
  scrollByTab.current[section]=window.scrollY;
  scrollByTab.current.books=0;catalogFocus.current=true;
  navigate({tab:'books',atlas:0,book:null,page:null,status:null,rating:null,category:null,q:null,searchMode:null,...values},true,null);
 }
 function search(){
  if(directBook)navigate({book:null},false);
  document.dispatchEvent(new Event('atlas-search'));
 }
 return <main data-exploring={exploring} className={v.shell} data-mode="library">
  {owner&&<OwnerTools live={!!liveSlug} refresh={()=>setRetry(i=>i+1)}/>}
  <header ref={header} className={v.masthead}>
   <button className={v.brand} title={title} onClick={()=>{filter({});catalogFocus.current=false;window.scrollTo(0,0);}}>
    <span className={v.glyph}>{data?.profile?.avatar?<img src={data.profile.avatar} alt="馆主头像"/>:'阅'}</span><span><strong>{title}</strong><small>个人书库 · READER</small></span>
   </button>
   <nav className={v.nav} aria-label="公开内容">
    <button aria-pressed={section==='books'} onClick={()=>mode(false)}>藏书</button>
    <button aria-pressed={exploring} disabled={!data?.books.length||failed} onClick={()=>mode(true)} className={v.map}><MapIcon/>思想地理 ↗</button>
    <button aria-pressed={activeTab==='newsletter'} onClick={()=>choose('newsletter')}>订阅</button>
    <button aria-pressed={activeTab==='reading'} onClick={()=>choose('reading')}>阅读洞察</button>
    {!!exhibitions.length&&<button aria-pressed={activeTab==='exhibitions'} onClick={()=>choose('exhibitions')}>主题展览</button>}
   </nav>
   <div className={v.tools}>
    {exploring&&<button aria-label="搜索" onClick={search}><Search size={18}/></button>}
    <LibraryAppearance/>
    {data&&(!owner||liveSlug)&&<button className={v.share} aria-label="复制书库链接" title="复制书库链接" onClick={()=>void copyBookLink()}><Share2 size={18}/>分享</button>}
   </div>
  </header>
  {notice&&!detail&&<p role="status" className={v.toast}>{notice}</p>}
  <div id="public-collection" className={exploring?chart.body:v.container}>
  {error?<p role="alert">{error} {error==='书库暂时载入失败，请重试。'&&<button onClick={()=>setRetry(v=>v+1)}>重试</button>}</p>:!data?<p role="status">正在打开书库…</p>:<>
   {directBook&&!linked&&<p role="alert">这本书已不在公开书库。 <button onClick={closeBook}>返回书库</button></p>}
    <section hidden={activeTab!=='books'}>
     {failed&&<p role="status">地图暂不可用，已切换到目录。</p>}
    <PublicBookCollection profile={data.profile} params={params} navigate={navigate} reading={linked??null} closeBook={closeBook} onLocate={failed?undefined:locateBook} sourceBooks={data.books} copyBook={owner&&!liveSlug?undefined:copyBookLink} atlas={map&&activeTab==='books'&&!failed} onMapError={()=>{setFailed(true);mode(false,true);}} key={retry} books={results||data.books} onOpen={book=>openBook(book,undefined,true)} onFind={showCatalog}
     topicSearch={data.recommendationEnabled?{active:results!==null,busy:searching,submit:query=>void recommend(query),clear:clearTopic}:undefined}
     searchFeedback={<>
      {params.get('searchMode')==='jev'&&!results&&!searching&&<p role="status">主题结果已失效，当前显示关键词匹配。可重新提交问题。</p>}
      {searching&&<p role="status">正在按主题查找… <button className="quiet-link" onClick={clearTopic}>取消</button></p>}
      {searchError&&<p role="alert">{searchError} <button className="quiet-link" onClick={clearTopic}>按关键词查找</button></p>}
      {results&&<p role="status">主题搜索 · {results.length} 本 <button className="quiet-link" onClick={clearTopic}>按关键词查找</button></p>}
     </>}/>
   </section>
   {activeTab==='exhibitions'&&exhibitions.length?<section className={exhibit.themes}>
    <h2 ref={exhibitionHeading} tabIndex={-1}>{currentExhibition?.title||'主题展览'}</h2>
    {currentExhibition?<><button className="quiet-link" onClick={()=>{navigate({exhibit:null});}}>全部展览</button>
     <ol>{currentExhibition.books.map(item=>{const book=byId.get(item.bookId);return book&&<li key={item.bookId}>
      <button className="quiet-link" onClick={event=>{event.currentTarget.focus({preventScroll:true});openBook(book,currentExhibition);}}>{book.title}</button>{item.note&&<p>{item.note}</p>}
     </li>;})}</ol>
    </>:<div className={exhibit.themeGrid}>{exhibitions.map(list=><button key={list.id} onClick={()=>showExhibition(list.id)}>
     <span className={exhibit.themeCovers}>{list.books.slice(0,3).map(item=>{const book=byId.get(item.bookId);return book&&<PublicCover key={item.bookId} book={book} decorative/>;})}</span>
     <strong>{list.title}</strong><small>{list.books.length} 本</small>
    </button>)}</div>}
   </section>:activeTab==='reading'?<Insights data={data} open={openBook} filter={filter}/>:
    activeTab==='newsletter'?<Subscriptions data={data} params={params} navigate={navigate}/>:null}
  </>}
  </div>
  {detail&&<PublicBookDetails book={detail.book} onClose={closeBook} note={note} related={related} completionLabel={detail.fromCatalog?(params.get('q')?.trim()?'返回搜索结果':'返回藏书目录'):undefined} onRelated={book=>openBook(book,undefined,detail.fromCatalog)}
   actions={<>
    {selectedId&&!failed&&<button className="quiet-link" onClick={()=>locateBook(detail.book)}>在地图中定位</button>}
    {selectedId&&(!owner||liveSlug)&&<button className="quiet-link" onClick={()=>void copyBookLink(selectedId)}>复制此书链接</button>}
    {route&&(nextBook?<button className="button secondary" onClick={()=>openBook(nextBook,route)}>本展下一本</button>:<button className="button secondary" onClick={()=>{closeBook();}}>返回本展</button>)}
    {notice&&<span role="status">{notice}</span>}
   </>}/>}
  {!exploring&&<LibraryFooter/>}
 </main>;
}
