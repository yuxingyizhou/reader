'use client';
import {useEffect,useRef,useState} from 'react';
import {shelfApi,shelfError} from '@/lib/bookshelf/api';
import type {ShelfItem,ShelfStatus} from '@/lib/bookshelf/types';
import {safeSourceUrl} from '@/lib/bookshelf/urls';
import {duration} from '@/lib/format';
import JournalPanel from '../JournalPanel';
import Amber from '../Amber';
import Dialog from './Dialog';
import {Cover,statusLabel} from './BookCard';
export default function BookDetail({item,userId,onClose,onChanged,onStart,onDiscuss}:{item:ShelfItem;userId:string;onClose:()=>void;onChanged:(item:ShelfItem|null)=>void;onStart:()=>Promise<void>;onDiscuss:()=>Promise<void>}){
 const [edit,setEdit]=useState(false),[draft,setDraft]=useState(item),[busy,setBusy]=useState(false),[error,setError]=useState('');const live=useRef(true);useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 async function run(f:()=>Promise<unknown>){if(busy)return;setBusy(true);setError('');try{await f();}catch(e){if(live.current)setError(shelfError(e));}finally{if(live.current)setBusy(false);}}
 const book=item.bookId?{id:item.bookId,title:item.title,author:item.author}:null,url=safeSourceUrl(item.sourceUrl);
 return <Dialog label="书籍详情" onClose={()=>{if(!busy)onClose();}}><div className="book-detail-top"><Cover item={item}/><div><div className="eyebrow">YOUR PRIVATE BOOKSHELF</div><h2>{item.title}</h2><p>{item.author}</p><label className="field">阅读状态<select aria-label="阅读状态" value={item.status} disabled={busy} onChange={e=>void run(async()=>{const next=await shelfApi.update(item.id,item,e.target.value as ShelfStatus);if(live.current){setDraft(next);onChanged(next);}})}>{Object.entries(statusLabel).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label><p className="small-copy">本站阅读 {duration(item.seconds)}{item.amberCreatedAt?' · 已生成琥珀':' · 累计五小时生成琥珀'}</p>{item.isbn&&<small>ISBN {item.isbn}</small>}{item.lastReadAt&&<p className="small-copy">最近阅读 {new Date(item.lastReadAt).toLocaleDateString('zh-CN')}（含导入日期）</p>}{url&&<p><a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">打开来源 ↗</a></p>}</div></div>
 {item.intro&&<section><h3>简介</h3><p className="book-intro">{item.intro}</p></section>}
 {item.externalProgress!=null&&<p className="small-copy">导入来源进度 {item.externalProgress}% · 不计入本站阅读时间</p>}
 <div className="shelf-actions">{item.hidden?<button className="button primary" disabled={busy} onClick={()=>void run(async()=>{const next=await shelfApi.restore(item.id);if(live.current)onChanged(next);})}>恢复到书架</button>:<><button className="button primary" disabled={busy} onClick={()=>void run(onStart)}>带这本书去阅读</button><button className="button secondary" disabled={busy} onClick={()=>void run(onDiscuss)}>这本书的匿名讨论</button><button className="text-button" disabled={busy} onClick={()=>setEdit(!edit)}>编辑资料</button><button className="text-button" disabled={busy} onClick={()=>{if(confirm('从书架移除？阅读记录、笔记和琥珀会保留。'))void run(async()=>{await shelfApi.hide(item.id);if(live.current)onChanged(null);});}}>从书架移除</button></>}</div>
 {!book&&<p className="small-copy">只有明确进入阅读或讨论时，书名和作者才会加入本站公共书目。导入来源、状态与私人笔记始终只对你可见。</p>}
 {edit&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{const next=await shelfApi.update(item.id,draft,item.status);if(live.current){onChanged(next);setEdit(false);}});}}><label className="field">书名<input value={draft.title} disabled={Boolean(book)} maxLength={120} required onChange={e=>setDraft({...draft,title:e.target.value})}/></label><label className="field">作者<input value={draft.author} disabled={Boolean(book)} maxLength={100} required onChange={e=>setDraft({...draft,author:e.target.value})}/></label>{book&&<p className="small-copy">已关联阅读记录，书名和作者保留；其他版本可另建。</p>}<label className="field">ISBN<input value={draft.isbn||''} onChange={e=>setDraft({...draft,isbn:e.target.value||null})}/></label><label className="field">封面链接<input value={draft.coverUrl||''} onChange={e=>setDraft({...draft,coverUrl:e.target.value||null})}/></label><label className="field">简介<textarea rows={4} value={draft.intro||''} onChange={e=>setDraft({...draft,intro:e.target.value||null})}/></label><button className="button primary" disabled={busy}>保存资料</button></form>}
 {book?<><Amber item={{book,seconds:item.seconds,amberCreatedAt:item.amberCreatedAt}} onOpen={()=>document.querySelector('.shelf-dialog .journal-panel')?.scrollIntoView({behavior:'auto'})}/><JournalPanel userId={userId} initialBook={book} bookOnly/></>:<p className="empty-copy">这本书还没有本站阅读记录。</p>}{error&&<p role="alert">{error}</p>}
 </Dialog>;
}
