'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';

import type {PublicLibraryBook} from '@/lib/library/models';
import {useCover} from '../shared/useCover';
import Dialog from '../shared/Dialog';
import styles from './public.module.css';

import v from './museum.module.css';
import {ArrowRight,Grid2X2, LibraryBig, Search, Shuffle, ListFilter} from 'lucide-react';
import type {Navigate} from './useLibraryRoute';
import {mapCategory} from './atlas/regions';
import {bookCategories} from '@/lib/bookshelf/categories';
import Guide from './atlas/Guide';
import chart from './atlas/chart.module.css';
import Atlas,{type Memory} from './atlas/Atlas';
import PublicBookMarquee from './PublicBookMarquee';

/** Accepts only the public book DTO. */
const initial={query:'',category:'',sort:'default',page:1,spines:false};
export default function PublicBookCollection({profile,books,sourceBooks=books,copyBook,extraFilters,onEditBook,onOpen,motion=true,sourceKey,topicSearch,searchFeedback,onFind,atlas,params,navigate,reading=null,closeBook,onLocate,onMapError}:{
 profile?:import('@/lib/library/models').PublicLibraryProfile;params?:URLSearchParams;navigate?:Navigate;reading?:PublicLibraryBook|null;closeBook?:()=>void;onLocate?:(book:PublicLibraryBook)=>void;sourceBooks?:PublicLibraryBook[];copyBook?:(id?:string)=>void;books:PublicLibraryBook[];extraFilters?:ReactNode;onEditBook?:(index:number)=>void;onOpen?:(book:PublicLibraryBook)=>void;
 motion?:boolean;sourceFiltered?:boolean;sourceKey?:string;searchFeedback?:ReactNode;
 onFind?:()=>void;atlas?:boolean;onMapError?:()=>void;
 topicSearch?:{active:boolean;busy:boolean;submit:(query:string)=>void;clear:()=>void};
}) {
 const [visited,setVisited]=useState(!!atlas);
 useEffect(()=>{if(atlas)setVisited(true);},[atlas]);
 const memory=useRef<Memory>({elapsed:0,page:0,paused:false});

 const [local,setView]=useState(initial);
 const requested=Number(params?.get('page')),order=params?.get('sort');
 const view=params?{query:(params.get('q')||'').slice(0,500),category:params.get('category')||'',
  page:Number.isSafeInteger(requested)&&requested>0?requested:1,sort:order==='title'||order==='year'||order==='rating'?order:'default',spines:false}:local;
 const {query,category,sort,page,spines}=view;
 const results=useRef<HTMLParagraphElement>(null);
 const locate=useRef(false);
 const [selected,setSelected]=useState<PublicLibraryBook|null>(null);
 useEffect(()=>{if(sourceKey!==undefined)setView(current=>({...current,page:1}));},[sourceKey]);
 function update(patch:Partial<typeof initial>,push=false){
  const next={...view,...patch};
  if(!navigate){setView(next);return;}
  navigate({q:next.query,category:next.category,sort:next.sort==='default'?null:next.sort,page:next.page>1?next.page:null,view:next.spines?'spines':null},push);
 }
 const open=onOpen||setSelected;
 const categories=onOpen?[...bookCategories]:
  [...new Set(sourceBooks.map(book=>book.category).filter((value):value is string=>!!value))].sort();
 const activeCategory=categories.includes(category)?category:'';
 const term=query.trim().toLocaleLowerCase();
 const hasStatus=sourceBooks.some(b=>b.status),hasRating=sourceBooks.some(b=>b.rating);
 const status=!atlas&&hasStatus?params?.get('status')||'':'';
 const rating=!atlas&&hasRating?Number(params?.get('rating')):0;
 const labels={read:'已读',reading:'在读',want:'想读'};
 const matches=books.filter(book=>(topicSearch?.active||[book.title,book.author,book.isbn,book.category,...(book.tags||[])].join(' ').toLocaleLowerCase().includes(term)))
  .sort((a,b)=>sort==='rating'?(b.rating??-1)-(a.rating??-1):sort==='title'?a.title.localeCompare(b.title,'zh'):sort==='year'?(b.publicationYear??0)-(a.publicationYear??0):0);
 const scoped=matches.filter(book=>(!activeCategory||mapCategory(book)===activeCategory)&&(!rating||book.rating===rating));
 const filtered=scoped.filter(book=>!status||book.status===status);
 const pages=Math.max(1,Math.ceil(filtered.length/24)),current=Math.min(page,pages);
 const visible=filtered.slice((current-1)*24,current*24);
 useEffect(()=>{
  if(!locate.current)return;
  locate.current=false;results.current?.focus({preventScroll:true});results.current?.scrollIntoView({block:'start'});
 },[current]);
 function changePage(page:number){locate.current=true;update({page},true);}
 function clear(){topicSearch?.clear();if(navigate)navigate({q:null,searchMode:null,status:null,rating:null,page:null,category:null},true,null);else update({query:'',category:'',page:1});}
 const random=()=>filtered[Math.floor(Math.random()*filtered.length)];
 const categoryPicker=<label className={styles.category}><ListFilter size={17}/>分类
  <select aria-label="分类" value={activeCategory} onChange={e=>atlas?select(e.target.value):update({category:e.target.value,page:1},true)}>
   <option value="">全部分类</option>{categories.map(value=><option key={value}>{value}</option>)}
  </select>
 </label>;
 const searchBox=onOpen?<div className={styles.catalogSearch}>
  <Search size={19} aria-hidden="true"/>{!atlas&&<strong>搜索</strong>}
  <input id={atlas?'atlas-search':'public-catalog-search'} type="search" aria-label="搜索书籍" placeholder={atlas?'全库搜索书名、作者、标签':topicSearch?'输入书名、作者或想读的主题':'搜索书名、作者、ISBN、标签'} maxLength={topicSearch?500:120} value={query}
   onChange={event=>{onFind?.();topicSearch?.clear();update({query:event.target.value,category:'',page:1});}}/>
  {topicSearch&&<button type="button" disabled={topicSearch.busy||!term} onClick={()=>{onFind?.();update({category:"",page:1});topicSearch.submit(query.trim());}}>语义找书</button>}
 </div>:<input type="search" aria-label="搜索书籍" placeholder="书名、作者、ISBN、标签" maxLength={120} value={query} onChange={event=>update({query:event.target.value,page:1})}/>;
 const [expanded,setExpanded]=useState(false);
 const [width,setWidth]=useState(0);
 const [folded,fold]=useState(false);
 const scroll=useRef(new Map<string,number>());
 useEffect(()=>{setExpanded(!!activeCategory);fold(false);setWidth(0);},[activeCategory]);
 useEffect(()=>{if(reading)fold(false);},[reading]);
 function detail(book:PublicLibraryBook|null){if(book)open(book);else if(reading)closeBook?.();}
 function select(name:string,author=''){
  fold(false);setExpanded(!!name);
  if(name&&!topicSearch?.active)topicSearch?.clear();
  navigate?.({category:name,page:name?null:page>1?page:null,book:null,...(name?{q:author}:{})},true,name?null:undefined);
 }
 return <>
  {(atlas||visited)&&onMapError&&<div className={chart.split} data-folded={folded} data-wide={!!activeCategory} style={width&&!folded?{gridTemplateColumns:'minmax(0,1fr) '+width+'px'}:undefined} hidden={!atlas}>
   <Atlas books={sourceBooks} reading={!!reading} active={!!atlas} memory={memory.current} category={activeCategory} select={select} fail={onMapError}/>
   {atlas&&<Guide scroll={scroll.current} folded={folded} fold={fold} locate={topicSearch?.active?onLocate:undefined} category={activeCategory} books={filtered} reading={reading} resize={setWidth} read={detail} expanded={expanded} expand={setExpanded}
    actions={<>{categoryPicker}<button className={chart.random} disabled={!filtered.length} onClick={()=>detail(random())}><Shuffle size={15}/>随机一本</button></>} searchBox={searchBox} feedback={searchFeedback} copy={copyBook} clear={clear} sort={sort} order={sort=>update({sort,page:1})} query={query}/>}
  </div>}
  {!atlas&&<>
  {navigate?<><section className={v.hero}>
   <div className={v.editorial}>探索 · 阅读 · 思考</div>
   <h1>问问<em>我的书库</em></h1>
   <p className={v.lede}>{sourceBooks.length} 条藏书记录 · 六个知识领域。{topicSearch?'描述想读的主题、故事或心情，找到下一本书。':'当前使用关键词搜索，可输入书名、作者或标签。'}</p>
   <form className={v.searchform} onSubmit={e=>{e.preventDefault();if(!term||topicSearch?.busy)return;
    navigate({status:null,category:null,rating:null,page:null},false);
    topicSearch?.submit(query.trim());document.getElementById('catalog')?.scrollIntoView();}}>
    <span className={v.spark}>✧</span>
    <input type="search" maxLength={500} aria-label="想读的书" value={query} placeholder="例如：关于权力与制度变迁的书" onChange={e=>{topicSearch?.clear();update({query:e.target.value,page:1});}}/>
    <button type="submit" className={v.go} aria-label={topicSearch?'语义找书':'开始找书'} disabled={!term||topicSearch?.busy}><ArrowRight/></button>
   </form>
   <div className={v.examples}>{['权力与制度变迁','关于人生与自由','精彩的悬疑推理','探索人工智能'].map((q,j)=><button className={v.chip} key={q} onClick={()=>{topicSearch?.clear();update({query:topicSearch?q:['制度','哲学','推理','人工智能'][j],page:1});}}>{q}</button>)}</div>
   <div className={v.secondary}><button disabled={!filtered.length} onClick={()=>open(random())}>⤨ 随机一本</button><button onClick={()=>document.getElementById('catalog')?.scrollIntoView()}>浏览藏书 ↓</button></div>
  </section>
  <div id="catalog" className={v.catalog}>
   <div className={v.identity}>
    <div className={v.identityMain}><div className={v.avatar}>{profile?.avatar?<img src={profile.avatar} alt="馆主头像"/>:(profile?.displayTitle||'阅')[0]}</div>
     <div><h2>{profile?.displayTitle?profile.displayTitle.endsWith('书库')?profile.displayTitle:profile.displayTitle+'的书库':'藏书目录'}</h2>
      {profile?.bio&&<p>{profile.bio}</p>}{profile?.links.map(url=><a key={url} className={v.shellLink} href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname}</a>)}</div>
    </div>
    <div className={v.count}><div><strong>{sourceBooks.length}</strong><span>藏书记录</span></div><div><strong>{bookCategories.length}</strong><span>知识领域</span></div></div>
   </div>
  </div>
  <div className={v.catalogToolbar}>
   {hasStatus&&<div className={v.states}>{Object.entries({'':'全部',...labels}).map(([id,name])=><button key={id} aria-pressed={status===id} onClick={()=>navigate({status:id,page:null})}>{name} {scoped.filter(b=>!id||b.status===id).length}</button>)}</div>}
   <label className={v.quickFind}><Search size={16}/><input id="public-catalog-search" type="search" aria-label="搜索书籍" placeholder="搜索书名、作者、分类、标签或 ISBN" maxLength={500} value={query} onChange={e=>{topicSearch?.clear();update({query:e.target.value,page:1});}}/></label>
   <select aria-label="书籍排序" value={sort} onChange={e=>update({sort:e.target.value,page:1},true)}><option value="default">默认顺序</option><option value="title">按书名</option>{hasRating&&<option value="rating">评分最高</option>}<option value="year">出版年最新</option></select>
  </div>
  <div className={v.sectionHead}><h3>{topicSearch?.active?'主题搜索':activeCategory||'全部藏书'}</h3></div>
  <div className={v.filter}>{['',...bookCategories].map(c=><button key={c} aria-pressed={activeCategory===c} onClick={()=>update({category:c,page:1},true)}>{c||'全部分类'} {matches.filter(b=>(!status||b.status===status)&&(!rating||b.rating===rating)&&(!c||mapCategory(b)===c)).length}</button>)}</div>
  {!!rating&&<button className={v.resetRating} onClick={()=>navigate({rating:null,page:null})}>清除 {rating} 星筛选 ×</button>}
  </>:<><div className={styles.catalogTools}>
  <div className={styles.filters}>
   {searchBox}
   <div className={styles.selectors}>{extraFilters}
     {categoryPicker}
     <select aria-label="书籍排序" value={sort} onChange={event=>update({sort:event.target.value,page:1})}><option value="default">默认顺序</option>{!onOpen&&<option value="rating">评分最高</option>}<option value="title">按书名</option><option value="year">出版年最新</option></select>
    </div>
  </div>

  <div className={styles.results}>
   <button className="button primary" disabled={!filtered.length} onClick={()=>open(random())}><Shuffle size={16} aria-hidden="true"/>从结果中随机</button>
   {!atlas&&<div className={styles.views} role="group" aria-label="展示方式">
    <button aria-label="封面视图" title="封面视图" aria-pressed={!spines} onClick={()=>update({spines:false})}><Grid2X2 size={18}/></button>
    <button aria-label="书脊视图" title="书脊视图" aria-pressed={spines} onClick={()=>update({spines:true})}><LibraryBig size={18}/></button>
   </div>}
  </div>
  </div>
  </>}
  {searchFeedback}
    <p ref={results} role="status" tabIndex={-1} className={navigate?v.results:styles.resultStatus}>共 {filtered.length} 本{pages>1&&` · 第 ${current} 页，第 ${(current-1)*24+1} 至 ${Math.min(current*24,filtered.length)} 本`}</p>
  {navigate?<div className={v.grid}>{visible.map((book,index)=><article className={v.cell} key={book.publicId||index}>
    <button className={v.book} onClick={event=>{event.currentTarget.focus({preventScroll:true});open(book);}}>
     <span className={v.cover}><PublicCover book={book} decorative eager={index<7}/>{book.status&&<span className={v.statusBadge+' '+(v[book.status]||'')}>{labels[book.status]}</span>}</span>
     <h4>{book.title}</h4>{book.author&&<p>{book.author}</p>}{book.rating&&<p className={v.stars}>{'★'.repeat(book.rating)}</p>}
    </button>
    {topicSearch?.active&&onLocate&&book.publicId&&<button className={v.locate} onClick={()=>onLocate(book)}>{mapCategory(book)} · 在地图中定位</button>}
   </article>)}</div>:spines?<PublicBookMarquee books={visible} motion={motion} onOpen={open}/>:<div className={styles.grid}>
   {visible.map((book,index)=><article key={book.publicId||index}><button className={styles.bookButton} onClick={event=>{event.currentTarget.focus({preventScroll:true});open(book);}}><PublicCover key={book.title+':'+book.coverUrl} book={book} decorative eager={index<6}/><h2>{book.title}</h2>{book.author&&<p>{book.author}</p>}</button>{topicSearch?.active&&onLocate&&book.publicId&&<button onClick={()=>onLocate(book)}>{mapCategory(book)} · 在地图中定位</button>}</article>)}
  </div>}
  {!filtered.length&&<p>没有符合条件的书籍。 {(term||activeCategory||rating||status)&&<button onClick={clear}>清除筛选</button>}</p>}
  {pages>1&&<nav className={navigate?v.pager:styles.pagination} aria-label="书籍分页"><button disabled={current===1} onClick={()=>changePage(current-1)}>上一页</button><span>{current} / {pages}</span><button disabled={current===pages} onClick={()=>changePage(current+1)}>下一页</button></nav>}
  </>}
  {selected&&<PublicBookDetails book={selected} onClose={()=>setSelected(null)} onEdit={onEditBook?()=>onEditBook(books.indexOf(selected)):undefined}/>}
 </>;
}

export function PublicCover({book,decorative=false,eager=false}:{book:PublicLibraryBook;decorative?:boolean;eager?:boolean}){
 const image=useCover(book.coverUrl,decorative);
 const seed=[...(book.title+'|'+book.author)].reduce((hash,char)=>(Math.imul(hash,31)+char.charCodeAt(0))>>>0,7);
 return image.src
  ?<img decoding="async" src={image.src} alt={decorative?'':`${book.title}封面`} loading={eager?'eager':'lazy'} onLoad={image.onLoad} onError={image.onError}/>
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
