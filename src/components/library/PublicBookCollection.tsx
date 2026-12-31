'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';

import type {PublicLibraryBook} from '@/lib/library/models';
import {useCover} from '../shared/useCover';
import Dialog from '../shared/Dialog';
import styles from './public.module.css';

import {Grid2X2, LibraryBig, Search, Shuffle} from 'lucide-react';
import {mapCategory} from './atlas/regions';
import {bookCategories} from '@/lib/bookshelf/categories';
import Guide from './atlas/Guide';
import chart from './atlas/chart.module.css';
import Atlas,{type Memory} from './atlas/Atlas';
import PublicBookMarquee from './PublicBookMarquee';

/** Accepts only the public book DTO. */
const initial={query:'',category:'',sort:'default',page:1,spines:false};
export default function PublicBookCollection({books,sourceBooks=books,copyBook,extraFilters,onEditBook,onOpen,motion=true,sourceFiltered=false,sourceKey,topicSearch,searchFeedback,onFind,atlas,onMap,onMapError}:{
 onMap?:()=>void;sourceBooks?:PublicLibraryBook[];copyBook?:(id?:string)=>void;books:PublicLibraryBook[];extraFilters?:ReactNode;onEditBook?:(index:number)=>void;onOpen?:(book:PublicLibraryBook)=>void;
 motion?:boolean;sourceFiltered?:boolean;sourceKey?:string;searchFeedback?:ReactNode;
 onFind?:()=>void;atlas?:boolean;onMapError?:()=>void;
 topicSearch?:{active:boolean;busy:boolean;submit:(query:string)=>void;clear:()=>void};
}) {
 const [visited,setVisited]=useState(!!atlas);
 useEffect(()=>{if(atlas)setVisited(true);},[atlas]);
 const memory=useRef<Memory>({elapsed:0,page:0,paused:false});

 const [view,setView]=useState(initial),{query,category,sort,page,spines}=view;
 const results=useRef<HTMLParagraphElement>(null);
 const locate=useRef(false);
 const [selected,setSelected]=useState<PublicLibraryBook|null>(null);
 useEffect(()=>{if(sourceKey!==undefined)setView(current=>({...current,page:1}));},[sourceKey]);
 useEffect(()=>{
  if(!onOpen)return;
  function restore(){
  const params=new URLSearchParams(location.search),page=Number(params.get('page'));
   const sort=params.get('sort');
   setView({query:(params.get('q')||'').slice(0,500),category:(params.get('category')||'').slice(0,80),
    sort:sort==='title'||sort==='year'?sort:'default',page:Number.isSafeInteger(page)&&page>0?page:1,spines:params.get('view')==='spines'});
  }
  restore();window.addEventListener('popstate',restore);
  return()=>window.removeEventListener('popstate',restore);
 },[Boolean(onOpen)]);
 function update(patch:Partial<typeof initial>,push=false){
  const next={...view,...patch};setView(next);
  if(!onOpen)return;
  const url=new URL(location.href);
  for(const [key,value] of Object.entries({q:next.query,category:next.category,sort:next.sort==='default'?'':next.sort,page:next.page>1?String(next.page):'',view:next.spines?'spines':''})){
   if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);
  }
  if(push)history.pushState(null,'',url);else history.replaceState(null,'',url);
 }
 const open=onOpen||setSelected;
 const categories=onOpen?[...bookCategories,...(sourceBooks.some(book=>!book.category)?['未分类']:[])]:
  [...new Set(sourceBooks.map(book=>book.category).filter((value):value is string=>!!value))].sort();
 const activeCategory=categories.includes(category)?category:'';
 const term=query.trim().toLocaleLowerCase();
 const matches=books.filter(book=>(topicSearch?.active||[book.title,book.author,book.isbn,...(book.tags||[])].join(' ').toLocaleLowerCase().includes(term)))
  .sort((a,b)=>!onOpen&&sort==='rating'?(b.rating??-1)-(a.rating??-1):sort==='title'?a.title.localeCompare(b.title,'zh'):sort==='year'?(b.publicationYear??0)-(a.publicationYear??0):0);
 const filtered=matches.filter(book=>!activeCategory||(activeCategory==='未分类'?!book.category:mapCategory(book)===activeCategory));
 const pages=Math.max(1,Math.ceil(filtered.length/24)),current=Math.min(page,pages);
 const visible=filtered.slice((current-1)*24,current*24);
 useEffect(()=>{
  if(!locate.current)return;
  locate.current=false;results.current?.focus({preventScroll:true});results.current?.scrollIntoView({block:'start'});
 },[current]);
 function changePage(page:number){locate.current=true;update({page});}
 function clear(){topicSearch?.clear();update({query:'',category:'',page:1});}
 const searchBox=onOpen?<div className={styles.catalogSearch}>
  <Search size={19} aria-hidden="true"/>
  <input id={atlas?'atlas-search':'public-catalog-search'} type="search" aria-label="搜索书籍" placeholder={topicSearch?'输入书名、作者或想读的主题':'搜索书名、作者、ISBN、标签'} maxLength={topicSearch?500:120} value={query}
   onChange={event=>{onFind?.();topicSearch?.clear();update({query:event.target.value,page:1});}}/>
  {topicSearch&&<button type="button" disabled={topicSearch.busy||!term} onClick={()=>{onFind?.();update({category:"",page:1});topicSearch.submit(query.trim());}}>语义找书</button>}
 </div>:<input type="search" aria-label="搜索书籍" placeholder="书名、作者、ISBN、标签" maxLength={120} value={query} onChange={event=>update({query:event.target.value,page:1})}/>;
 const [expanded,setExpanded]=useState(false);
 const [width,setWidth]=useState(0);
 const [reading,setReading]=useState<PublicLibraryBook|null>(null);
 function detail(book:PublicLibraryBook|null){
  setReading(book);
  const u=new URL(location.href);
  if(book?.publicId){u.searchParams.set('book',book.publicId);u.searchParams.set('atlas','1');history.pushState(null,'',u);}
  else if(u.searchParams.has('book')){u.searchParams.delete('book');history.replaceState(null,'',u);}
 }
 useEffect(()=>{
  if(!atlas)return;
  function sync(){
   const params=new URLSearchParams(location.search);
   const book=sourceBooks.find(b=>!!b.publicId&&b.publicId===params.get('book'));
   setReading(book??null);setExpanded(!!book||!!params.get('category'));
  }
  sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);
 },[atlas,sourceBooks]);
 function select(name:string,author=''){
  detail(null);setExpanded(!!name);if(author)topicSearch?.clear();
  update({category:name,page:1,...(author?{query:author}:{})},name!==category);
 }
 useEffect(()=>{if(!atlas){setExpanded(false);setReading(null);}},[atlas]);
 return <>
  {(atlas||visited)&&onMapError&&<div className={chart.split} data-wide={expanded||!!reading} style={width?{gridTemplateColumns:'minmax(0,1fr) '+width+'px'}:undefined} hidden={!atlas}>
   <Atlas books={matches} reading={!!reading} active={!!atlas} memory={memory.current} category={activeCategory} select={select} fail={onMapError}/>
   {atlas&&<Guide category={activeCategory} books={filtered} reading={reading} resize={setWidth} read={detail} expanded={expanded} expand={setExpanded}
    searchBox={searchBox} feedback={searchFeedback} copy={copyBook} clear={clear} sort={sort} order={sort=>update({sort,page:1})} query={query}/>}
  </div>}
  {!atlas&&<>
  <div className={styles.catalogTools}>
  <div className={styles.filters}>
   {searchBox}
   <details className={styles.filterOptions}>
    <summary>筛选{(activeCategory||sourceFiltered)?' · '+(Number(!!activeCategory)+Number(sourceFiltered)):''}</summary>
    <div>{extraFilters}
     <select aria-label="分类" value={activeCategory} onChange={event=>update({category:event.target.value,page:1})}><option value="">全部分类</option>{categories.map(value=><option key={value}>{value}</option>)}</select>
     <select aria-label="书籍排序" value={sort} onChange={event=>update({sort:event.target.value,page:1})}><option value="default">默认顺序</option>{!onOpen&&<option value="rating">评分最高</option>}<option value="title">按书名</option><option value="year">出版年最新</option></select>
    </div>
   </details>
  </div>

  <div className={styles.results}>
   <button className="button secondary" disabled={!filtered.length} onClick={()=>open(filtered[Math.floor(Math.random()*filtered.length)])}><Shuffle size={16} aria-hidden="true"/>从结果中随机</button>
   {!atlas&&<div className={styles.views} role="group" aria-label="展示方式">
    <button aria-label="封面视图" title="封面视图" aria-pressed={!spines} onClick={()=>update({spines:false})}><Grid2X2 size={18}/></button>
    <button aria-label="书脊视图" title="书脊视图" aria-pressed={spines} onClick={()=>update({spines:true})}><LibraryBig size={18}/></button>
   </div>}
  </div>
  </div>
  {searchFeedback}
    <p ref={results} role="status" tabIndex={-1} className={styles.resultStatus}>共 {filtered.length} 本{pages>1&&` · 第 ${current} 页，第 ${(current-1)*24+1} 至 ${Math.min(current*24,filtered.length)} 本`}</p>
  {spines?<PublicBookMarquee books={visible} motion={motion} onOpen={open}/>:<div className={styles.grid}>
   {visible.map((book,index)=><article key={book.publicId||index}><button className={styles.bookButton} onClick={event=>{event.currentTarget.focus({preventScroll:true});open(book);}}><PublicCover key={book.title+':'+book.coverUrl} book={book} decorative eager={index<6}/><h2>{book.title}</h2>{book.author&&<p>{book.author}</p>}</button>{topicSearch?.active&&onMap&&<button onClick={()=>{select(mapCategory(book));onMap();}}>{mapCategory(book)} · 在地图中定位</button>}</article>)}
  </div>}
  {!filtered.length&&<p>没有符合条件的书籍。 {(term||activeCategory)&&<button onClick={clear}>清除筛选</button>}</p>}
  {pages>1&&<nav className={styles.pagination} aria-label="书籍分页"><button disabled={current===1} onClick={()=>changePage(current-1)}>上一页</button><span>{current} / {pages}</span><button disabled={current===pages} onClick={()=>changePage(current+1)}>下一页</button></nav>}
  </>}
  {selected&&<PublicBookDetails book={selected} onClose={()=>setSelected(null)} onEdit={onEditBook?()=>onEditBook(books.indexOf(selected)):undefined}/>}
 </>;
}

export function PublicCover({book,decorative=false,eager=false}:{book:PublicLibraryBook;decorative?:boolean;eager?:boolean}){
 const image=useCover(book.coverUrl,decorative);
 const seed=[...(book.title+'|'+book.author)].reduce((hash,char)=>(Math.imul(hash,31)+char.charCodeAt(0))>>>0,7);
 return image.src
  ?<img src={image.src} alt={decorative?'':`${book.title}封面`} loading={eager?'eager':'lazy'} onLoad={image.onLoad} onError={image.onError}/>
  :<div className={styles.cover} data-cover-fallback={seed%3} aria-hidden={decorative||undefined}>{image.label&&<small>{image.label}</small>}<strong>{book.title}</strong>{book.author&&<small>{book.author}</small>}</div>;
}

export function PublicBookDetails({book,onClose,onEdit,note,related,onRelated,actions,completionLabel='完成'}:{
 book:PublicLibraryBook;onClose:()=>void;onEdit?:()=>void;note?:string;
 related?:PublicLibraryBook[];onRelated?:(book:PublicLibraryBook)=>void;actions?:ReactNode;completionLabel?:string;
}) {
 return <Dialog className="library-book-dialog" label={book.title} onClose={onClose} header={<h2>{book.title}</h2>} footer={<><div className={styles.detailActions}>{onEdit&&<button className="button secondary" onClick={onEdit}>管理书籍资料</button>}{actions}</div><button className="button secondary" onClick={onClose}>{completionLabel}</button></>}>
  <BookInformation {...{book,note,related,onRelated,onEdit}}/>
 </Dialog>;
}

export function BookInformation({book,note,related,onRelated,onEdit}:{
 book:PublicLibraryBook;note?:string;related?:PublicLibraryBook[];onRelated?:(book:PublicLibraryBook)=>void;onEdit?:()=>void
}){
 const facts=[['ISBN',book.isbn],['页数',book.pages],['出版年',book.publicationYear],['分类',book.category]].filter(([,value])=>value!=null&&value!=='');
 return <div className={styles.detailLayout}><aside className={styles.detailCover}><PublicCover key={`${book.title}:${book.coverUrl}`} book={book}/></aside><div className={styles.detailContent}>
   <p className={styles.detailAuthor}>{book.author}</p>
   {note&&<section className={styles.introduction}><h3>馆主荐语</h3><p className={styles.intro}>{note}</p></section>}
   {book.rating!=null&&<p>书架评分 {book.rating} / 5</p>}
   {!!book.tags?.length&&<ul className={styles.bookTags} aria-label="书籍标签">{book.tags.map(t=><li key={t}>{t}</li>)}</ul>}
   <section className={styles.introduction}><h3>内容简介</h3>{book.intro?<p className={styles.intro}>{book.intro}</p>:<p className={styles.missing}>暂无简介。{onEdit?'可在书籍资料中补充。':''}</p>}</section>
   {!!facts.length&&<details className={styles.introduction} open={onEdit?true:undefined}><summary>版本资料</summary><dl className={styles.bookFacts}>{facts.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></details>}
   {!!related?.length&&<section className={styles.introduction}><h3>相关藏书</h3><ul>{related.map((item,index)=><li key={item.publicId||index}><button className="quiet-link" onClick={()=>onRelated?.(item)}>{item.author&&item.author===book.author?'同作者':'同主题'} · {item.title}</button></li>)}</ul></section>}
  </div></div>;
}
