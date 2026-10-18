'use client';
import {useEffect,useRef,useState} from 'react';
import type {ShelfBook} from '@/lib/types';
import Amber from './Amber';

const PAGE_SIZE=4;
export default function AmberCollection({items,onOpen}:{items:ShelfBook[];onOpen:(item:ShelfBook)=>void}){
 const [page,setPage]=useState(1),ref=useRef<HTMLElement>(null),pages=Math.max(1,Math.ceil(items.length/PAGE_SIZE)),current=Math.min(page,pages);
 useEffect(()=>setPage(p=>Math.min(p,pages)),[pages]);
 function change(next:number){setPage(next);ref.current?.scrollIntoView({block:'start',behavior:'auto'});}
 return <section ref={ref} className="amber-collection" aria-label="书籍与琥珀收藏">
  <p className="amber-collection-count">共 {items.length} 本书 · 已形成 {items.filter(i=>Boolean(i.amberCreatedAt)).length} 枚琥珀</p>
  <div className="amber-grid">{items.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(item=><Amber key={item.book.id} item={item} onOpen={()=>onOpen(item)}/>)}</div>
  {pages>1&&<nav className="collection-pagination" aria-label="琥珀分页"><button disabled={current<=1} onClick={()=>change(current-1)}>上一页</button><span aria-live="polite">第 {current} / {pages} 页</span><button disabled={current>=pages} onClick={()=>change(current+1)}>下一页</button></nav>}
 </section>;
}
