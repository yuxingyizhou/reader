'use client';
import {useEffect,useRef,useState} from 'react';
import {booksApi,bookError} from '@/lib/books';
import type {Book} from '@/lib/types';
export default function BookPicker({onPick}:{onPick:(book:Book)=>void}){
 const [books,setBooks]=useState<Book[]>([]),[query,setQuery]=useState(''),[title,setTitle]=useState(''),[author,setAuthor]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);const generation=useRef(0);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{const n=++generation.current;const t=setTimeout(()=>{void booksApi.catalog(query).then(b=>{if(n===generation.current){setBooks(b);setError('');}}).catch(e=>{if(n===generation.current)setError(bookError(e));});},200);return()=>{clearTimeout(t);generation.current++;};},[query]);
 async function add(e:React.FormEvent){e.preventDefault();if(busy)return;setBusy(true);setError('');try{const book=await booksApi.add(title.trim(),author.trim());if(mounted.current)onPick(book);}catch(e){if(mounted.current)setError(bookError(e));}finally{if(mounted.current)setBusy(false);}}
 return <><div className="eyebrow">THE BOOK IN YOUR HANDS</div><h2>这次，读哪一本？</h2><p>记录你正在读的纸质书或电子书。</p><label className="field">查找已有书籍<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="书名或作者" maxLength={120}/></label><div className="book-picks">{books.map(b=><button key={b.id} className="book-pick" onClick={()=>onPick(b)}><strong>{b.title}</strong><span>{b.author}</span><small>选择 →</small></button>)}</div><form onSubmit={add}><h3>加入正在读的书</h3><label className="field">书名<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="field">作者<input required maxLength={100} value={author} onChange={e=>setAuthor(e.target.value)}/></label><button className="button primary" disabled={busy||!title.trim()||!author.trim()}>{busy?'正在加入…':'选这本书，开始阅读'}</button></form>{error&&<p className="inline-error" role="alert">{error}</p>}</>;
}
