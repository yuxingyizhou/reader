'use client';
import {useState,type ReactNode} from 'react';
import type {LibraryBook} from '@/lib/library/models';
import type {ShelfItem} from '@/lib/bookshelf/types';
import BookCard from '../bookshelf/BookCard';
export default function DiscoveryBooks({books,onOpen,children}:{books:LibraryBook[];onOpen:(b:ShelfItem)=>void;children:ReactNode}){
 const [category,setCategory]=useState(''),[sort,setSort]=useState(''),[page,setPage]=useState(1);
 const categories=[...new Set(books.map(b=>b.details.category).filter((v):v is string=>!!v))].sort();
 const active=!!category||!!sort,filtered=books.filter(b=>!category||b.details.category===category).sort((a,b)=>{
  const reading=Number(b.status==='reading')-Number(a.status==='reading');if(reading)return reading;
  if(sort==='rating')return (b.details.rating??-1)-(a.details.rating??-1)||a.id.localeCompare(b.id);
  if(sort==='year')return (b.details.publicationYear??-1)-(a.details.publicationYear??-1)||a.id.localeCompare(b.id);
  return b.addedAt.localeCompare(a.addedAt)||a.id.localeCompare(b.id);
 }),pages=Math.max(1,Math.ceil(filtered.length/24)),current=Math.min(page,pages);
 return <><div className="shelf-search-tools" style={{padding:'20px 0',flexWrap:'wrap'}}><label>分类 <select aria-label="按分类浏览全库" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">全部分类</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>发现排序 <select aria-label="发现排序" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="">使用下方书架排序</option><option value="rating">本人评分最高</option><option value="year">出版年最新</option></select></label>{active&&<button onClick={()=>{setCategory('');setSort('');setPage(1);}}>返回书架筛选</button>}</div>{active?<><p role="status">共 {filtered.length} 本 · 在读优先</p><div className="shelf-grid">{filtered.slice((current-1)*24,current*24).map(b=><BookCard key={b.id} item={b} onOpen={()=>onOpen(b)}/>)}</div><nav className="shelf-pagination" aria-label="分类书架分页"><button disabled={current===1} onClick={()=>setPage(current-1)}>上一页</button><span>{current} / {pages}</span><button disabled={current===pages} onClick={()=>setPage(current+1)}>下一页</button></nav></>:children}</>;
}
