'use client';
import {useState,type ReactNode} from 'react';
import type {PublicLibraryBook} from '@/lib/library/models';
import Dialog from '../bookshelf/Dialog';
import styles from './public.module.css';

/** Accepts only the public book DTO; private shelf objects never reach this view. */
export default function PublicBookCollection({books,beforeBooks,extraFilters,onEditBook}:{books:PublicLibraryBook[];beforeBooks?:ReactNode;extraFilters?:ReactNode;onEditBook?:(index:number)=>void}) {
 const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[sort,setSort]=useState('default'),[page,setPage]=useState(1),[selected,setSelected]=useState<{book:PublicLibraryBook;onEdit?:()=>void}|null>(null);
 const categories=[...new Set(books.map(b=>b.category).filter((v):v is string=>!!v))].sort();
 const filtered=books.filter(b=>(!category||b.category===category)&&[b.title,b.author,b.isbn,...(b.tags||[])].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice().sort((a,b)=>sort==='rating'?(b.rating??-1)-(a.rating??-1):sort==='title'?a.title.localeCompare(b.title,'zh'):sort==='year'?(b.publicationYear??0)-(a.publicationYear??0):0);
 const pages=Math.max(1,Math.ceil(filtered.length/24)),current=Math.min(page,pages);
 return <><div className={styles.filters}><input aria-label="搜索书籍" placeholder="书名、作者、ISBN、标签" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>{extraFilters}<select aria-label="分类" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">全部分类</option>{categories.map(c=><option key={c}>{c}</option>)}</select><select aria-label="书籍排序" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="default">默认顺序</option><option value="rating">评分最高</option><option value="title">按书名</option><option value="year">出版年最新</option></select></div><p role="status">共 {filtered.length} 本</p>{!query&&!category&&beforeBooks}<div className={styles.grid}>{filtered.slice((current-1)*24,current*24).map((b,i)=><article key={i}><button className={styles.bookButton} onClick={()=>{const index=books.indexOf(b);setSelected({book:b,onEdit:onEditBook?()=>onEditBook(index):undefined});}}><PublicCover key={`${b.title}:${b.coverUrl}`} book={b} decorative/><h2>{b.title}</h2><p>{b.author}</p></button></article>)}</div>{!filtered.length&&<p>没有符合条件的书籍。</p>}{pages>1&&<nav aria-label="书籍分页"><button disabled={current===1} onClick={()=>setPage(current-1)}>上一页</button><span>{current} / {pages}</span><button disabled={current===pages} onClick={()=>setPage(current+1)}>下一页</button></nav>}{selected&&<PublicBookDetails book={selected.book} onClose={()=>setSelected(null)} onEdit={selected.onEdit}/>}</>;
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
