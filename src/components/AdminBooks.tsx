'use client';
import {useEffect,useRef,useState} from 'react';
import {apiFetch} from '@/lib/auth-client';
import type {Book} from '@/lib/types';
import AdminDeleteConfirm from './AdminDeleteConfirm';

export default function AdminBooks({onDeleted}:{onDeleted?:(title:string)=>void}){
 const [query,setQuery]=useState(''),[page,setPage]=useState(1),[data,setData]=useState<{items:Book[];total:number;pages:number}>({items:[],total:0,pages:1}),[loading,setLoading]=useState(false),[error,setError]=useState(''),[removing,setRemoving]=useState<Book|null>(null),[revision,setRevision]=useState(0);
 const epoch=useRef(0);useEffect(()=>()=>{epoch.current++;},[]);
 useEffect(()=>{const controller=new AbortController(),n=++epoch.current;setLoading(true);setError('');setData(d=>({...d,items:[]}));const timer=setTimeout(()=>{void apiFetch<{items:Book[];total:number;pages:number;page:number}>(`/api/admin/books?q=${encodeURIComponent(query)}&page=${page}`,{signal:controller.signal}).then(r=>{if(n===epoch.current){setData(r);setPage(r.page);}}).catch(()=>{if(n===epoch.current&&!controller.signal.aborted)setError('无法读取书目，请重试。');}).finally(()=>{if(n===epoch.current)setLoading(false);});},200);return()=>{clearTimeout(timer);controller.abort();};},[query,page,revision]);
 async function remove(book:Book){const generation=epoch.current;await apiFetch(`/api/admin/books/${encodeURIComponent(book.id)}/delete`,{method:'POST',body:JSON.stringify({confirmation:book.title})});if(generation!==epoch.current)return;setRevision(n=>n+1);onDeleted?.(book.title);}
 return <><section className="admin-book-section"><div className="admin-section-heading"><h2>书目</h2><span>共 {data.total} 本</span></div><p className="small-copy">这里管理公共与私人书目。私人文件正文仍仅上传者可读；删除书目会清除关联内容，请核对后操作。</p><label className="field">查找书目<input placeholder="书名或作者" value={query} maxLength={120} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>{loading&&<p role="status">正在读取书目…</p>}
  <div className="admin-book-list">{data.items.map(book=><article key={book.id}><div><h3>{book.title}</h3><p>{book.author}</p></div><button className="admin-row-button admin-danger-text" aria-label={`删除书目 ${book.title}`} onClick={()=>setRemoving(book)}>删除书目</button></article>)}</div>
  {!loading&&!error&&!data.items.length&&<p className="small-copy">没有找到书目。</p>}{error&&<p role="alert">{error}<button className="text-button" onClick={()=>setRevision(n=>n+1)}>重试</button></p>}
  {data.pages>1&&<nav className="collection-pagination" aria-label="书目管理分页"><button disabled={loading||page<=1} onClick={()=>setPage(page-1)}>上一页</button><span>第 {page} / {data.pages} 页</span><button disabled={loading||page>=data.pages} onClick={()=>setPage(page+1)}>下一页</button></nav>}
  {removing&&<AdminDeleteConfirm kind="book" label={`《${removing.title}》 · ${removing.author}`} confirmation={removing.title} onClose={()=>setRemoving(null)} onDelete={()=>remove(removing)}/>}
 </section></>;
}
