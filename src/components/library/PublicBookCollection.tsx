'use client';
import {useState,type ReactNode} from 'react';
import type {PublicLibraryBook} from '@/lib/library/models';
import Dialog from '../bookshelf/Dialog';
import styles from './public.module.css';

import {Grid2X2, LibraryBig, Shuffle} from 'lucide-react';
import PublicBookMarquee from './PublicBookMarquee';

/** Accepts only the public book DTO. */
export default function PublicBookCollection({books,extraFilters,onEditBook,motion=true,sourceFiltered=false}:{books:PublicLibraryBook[];extraFilters?:ReactNode;onEditBook?:(index:number)=>void;motion?:boolean;sourceFiltered?:boolean}) {
 const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[sort,setSort]=useState('default');
 const [page,setPage]=useState(1),[spines,setSpines]=useState(false);
 const [selected,setSelected]=useState<PublicLibraryBook|null>(null);
 const categories=[...new Set(books.map(book=>book.category).filter((value):value is string=>!!value))].sort();
 const activeCategory=categories.includes(category)?category:'';
 const term=query.trim().toLocaleLowerCase();
 const filtered=books.filter(book=>(!activeCategory||book.category===activeCategory)&&[book.title,book.author,book.isbn,...(book.tags||[])].join(' ').toLocaleLowerCase().includes(term))
  .sort((a,b)=>sort==='rating'?(b.rating??-1)-(a.rating??-1):sort==='title'?a.title.localeCompare(b.title,'zh'):sort==='year'?(b.publicationYear??0)-(a.publicationYear??0):0);
 const pages=Math.max(1,Math.ceil(filtered.length/24)),current=Math.min(page,pages);
 const visible=filtered.slice((current-1)*24,current*24);
 function clear(){setQuery('');setCategory('');setPage(1);}
 return <>
  <div className={styles.filters}>
   <input type="search" aria-label="搜索书籍" placeholder="书名、作者、ISBN、标签" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/>
   <details className={styles.filterOptions}>
    <summary>筛选{(activeCategory||sourceFiltered)?' · '+(Number(!!activeCategory)+Number(sourceFiltered)):''}</summary>
    <div>{extraFilters}
     <select aria-label="分类" value={activeCategory} onChange={event=>{setCategory(event.target.value);setPage(1);}}><option value="">全部分类</option>{categories.map(value=><option key={value}>{value}</option>)}</select>
     <select aria-label="书籍排序" value={sort} onChange={event=>{setSort(event.target.value);setPage(1);}}><option value="default">默认顺序</option><option value="rating">评分最高</option><option value="title">按书名</option><option value="year">出版年最新</option></select>
    </div>
   </details>
  </div>
  <div className={styles.results}>
   <p role="status">共 {filtered.length} 本</p>
   <button className="button secondary" disabled={!filtered.length} onClick={()=>setSelected(filtered[Math.floor(Math.random()*filtered.length)])}><Shuffle size={16} aria-hidden="true"/>从结果中随机</button>
   <div className={styles.views} role="group" aria-label="展示方式">
    <button aria-label="封面视图" title="封面视图" aria-pressed={!spines} onClick={()=>setSpines(false)}><Grid2X2 size={18}/></button>
    <button aria-label="书脊视图" title="书脊视图" aria-pressed={spines} onClick={()=>setSpines(true)}><LibraryBig size={18}/></button>
   </div>
  </div>
  {spines?<PublicBookMarquee books={visible} motion={motion} onOpen={setSelected}/>:<div className={styles.grid}>
   {visible.map((book,index)=><article key={index}><button className={styles.bookButton} onClick={()=>setSelected(book)}><PublicCover key={book.title+':'+book.coverUrl} book={book} decorative/><h2>{book.title}</h2>{book.author&&<p>{book.author}</p>}</button></article>)}
  </div>}
  {!filtered.length&&<p>没有符合条件的书籍。 {(term||activeCategory)&&<button onClick={clear}>清除筛选</button>}</p>}
  {pages>1&&<nav className={styles.pagination} aria-label="书籍分页"><button disabled={current===1} onClick={()=>setPage(current-1)}>上一页</button><span>{current} / {pages}</span><button disabled={current===pages} onClick={()=>setPage(current+1)}>下一页</button></nav>}
  {selected&&<PublicBookDetails book={selected} onClose={()=>setSelected(null)} onEdit={onEditBook?()=>onEditBook(books.indexOf(selected)):undefined}/>}
 </>;
}

export function PublicCover({book,decorative=false}:{book:PublicLibraryBook;decorative?:boolean}){const [failed,setFailed]=useState(false);return book.coverUrl&&!failed?<img src={book.coverUrl} alt={decorative?'':`${book.title}封面`} loading="lazy" onError={()=>setFailed(true)}/>:<div className={styles.cover} data-cover-fallback aria-hidden={decorative||undefined}>{book.title}</div>;}

export function PublicBookDetails({book,onClose,onEdit}:{book:PublicLibraryBook;onClose:()=>void;onEdit?:()=>void}) {
 return <Dialog className="library-book-dialog" label={book.title} onClose={onClose} header={<h2>{book.title}</h2>} footer={<><div>{onEdit&&<button className="button secondary" onClick={onEdit}>管理书籍资料</button>}</div><button className="button secondary" onClick={onClose}>完成</button></>}>
  <div className={styles.detailLayout}><aside className={styles.detailCover}><PublicCover key={`${book.title}:${book.coverUrl}`} book={book}/></aside><div className={styles.detailContent}>
   <p className={styles.detailAuthor}>{book.author}</p>
   <dl className={styles.bookFacts}>{[['书架评分',book.rating!=null?`${book.rating} / 5`:null],['ISBN',book.isbn],['页数',book.pages],['出版年',book.publicationYear],['分类',book.category]].filter(([,v])=>v!=null&&v!=='').map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
   {!!book.tags?.length&&<ul className={styles.bookTags} aria-label="书籍标签">{book.tags.map(t=><li key={t}>{t}</li>)}</ul>}
   <section className={styles.introduction}><h3>内容简介</h3>{book.intro?<p className={styles.intro}>{book.intro}</p>:<p className={styles.missing}>暂无简介。{onEdit?'可在书籍资料中补充。':''}</p>}</section>
  </div></div>
 </Dialog>;
}
