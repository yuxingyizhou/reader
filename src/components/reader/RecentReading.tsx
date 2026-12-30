'use client';
import {useEffect,useRef,useState} from 'react';
import {useCover} from '../shared/useCover';
import Link from 'next/link';
import {RefreshCw} from 'lucide-react';
import {readerSyncApi} from '@/lib/reader/sync-api';
import {listUploads} from '@/lib/reader/shared-api';
import {readerStore} from '@/lib/reader/local-store';
import {subscribeIdentityInvalidation} from '@/lib/auth-client';
import {coverImageUrl} from '@/lib/bookshelf/cover-image';
import type {ShelfItem} from '@/lib/bookshelf/types';
import type {ReaderRecentItem} from '@/lib/reader/state-types';
function RecentCover({title,url}:{title:string;url:string|null}){const image=useCover(url,true);return <span className="reader-recent-cover" aria-hidden="true"><span className="reader-recent-cover-text">{title}</span>{image.src&&<img src={image.src} alt="" loading="lazy" onLoad={image.onLoad} onError={image.onError}/>}</span>;}
export function continueReading(router:{push:(url:string)=>void}){
 return (item:ReaderRecentItem,chooseVersions=false)=>{
  const {scope,uploadId}=item;
  const version=chooseVersions?'&versions=1':uploadId?'&upload='+uploadId:'';
  router.push(`/read?book=${scope.bookId}&version=${scope.hash}${version}`);
 };
}
export default function RecentReading({userId,revision=0,onContinue,heading=true,covers=[],shelfPreview=false}:{userId:string;revision?:number;onContinue:(item:ReaderRecentItem,chooseVersions?:boolean)=>void;heading?:boolean;covers?:ShelfItem[];shelfPreview?:boolean}){
 const [items,setItems]=useState<ReaderRecentItem[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),generation=useRef(0),request=useRef<AbortController|null>(null);
 const [checking,setChecking]=useState(''),[unavailable,setUnavailable]=useState('');
 const versionRequest=useRef<AbortController|null>(null);
 const keyOf=(item:ReaderRecentItem)=>item.scope.bookId+item.scope.hash;
 useEffect(()=>{
  setChecking('');setUnavailable('');
  const abort=()=>versionRequest.current?.abort();
  const unsubscribe=subscribeIdentityInvalidation(abort);
  return()=>{abort();unsubscribe();};
 },[userId,revision,refresh]);
 async function resume(item:ReaderRecentItem){
  versionRequest.current?.abort();
  const controller=new AbortController(),{bookId,hash}=item.scope,key=keyOf(item);
  versionRequest.current=controller;setChecking(key);setUnavailable('');
  try{
   const local=await readerStore.getFile({userId,bookId}).catch(()=>null);
   if(controller.signal.aborted)return;
   if(local?.hash===hash){onContinue(item);return;}
   const page=await listUploads(bookId,1,controller.signal,hash);
   if(controller.signal.aborted)return;
   const upload=page.items.find(version=>version.id===item.uploadId)||page.items[0];
   if(upload)onContinue({...item,uploadId:upload.id});else setUnavailable(key);
  }catch{if(!controller.signal.aborted)onContinue(item);}
  finally{if(!controller.signal.aborted)setChecking('');}
 }
 async function load(after:string|null){request.current?.abort();const c=new AbortController(),ticket=++generation.current;request.current=c;setBusy(true);setError('');try{const page=await readerSyncApi.recent(after,c.signal);if(c.signal.aborted||ticket!==generation.current)return;setItems(old=>after?[...old,...page.items.filter(item=>!old.some(v=>v.scope.bookId===item.scope.bookId&&v.scope.hash===item.scope.hash))]:page.items);setCursor(page.nextCursor);}catch{if(!c.signal.aborted&&ticket===generation.current)setError('阅读记忆暂时无法连接，仍可从书架选书。');}finally{if(ticket===generation.current)setBusy(false);}}
 useEffect(()=>{setItems([]);setCursor(null);void load(null);const unsubscribe=subscribeIdentityInvalidation(()=>{generation.current++;request.current?.abort();setItems([]);setCursor(null);});return()=>{generation.current++;request.current?.abort();unsubscribe();};},[userId,revision,refresh]);
 const visible=shelfPreview?items.slice(0,4):items;
 const showAll=shelfPreview&&(items.length>4||!!cursor);
 const allLink=shelfPreview&&(showAll||items.length>2)&&<Link className={showAll?'recent-all':'recent-all mobile-only-recent'} href="/read">查看全部 →</Link>;
 return <section className={shelfPreview?'reader-recent shelf-recent':'reader-recent'} aria-label="最近阅读"><header>{heading&&<h2>继续阅读</h2>}
 {heading&&allLink}
 <button type="button" aria-label="刷新阅读记忆" disabled={busy} onClick={()=>setRefresh(v=>v+1)}><RefreshCw size={17}/></button></header>{!items.length&&!busy&&!error&&<p className="small-copy">还没有阅读记忆。</p>}<div className="reader-recent-grid">{visible.map(item=>{const book=covers.find(b=>b.bookId===item.scope.bookId)||item.cover,url=book?coverImageUrl(book,'M'):null;return <article key={item.scope.bookId+item.scope.hash}><button type="button" className="reader-recent-row" aria-label={`继续阅读《${item.title}》`} aria-busy={checking===keyOf(item)} onClick={()=>void resume(item)}><RecentCover key={url||'text'} title={item.title} url={url}/><span className="reader-recent-info"><h3>{item.title}</h3><span>{item.author}</span><span className="reader-recent-progress"><span className="reader-recent-track" aria-hidden="true"><i style={{width:`${item.position.progress*100}%`}}/></span><small>{Math.round(item.position.progress*100)}%</small></span><small>{item.position.sectionLabel||'正文'} · {new Date(item.updatedAt).toLocaleDateString('zh-CN')}</small></span></button>{unavailable===keyOf(item)&&<p role="status">原版本在此设备不可用。 <button className="quiet-link" onClick={()=>onContinue(item,true)}>查看可用版本</button></p>}</article>;})}</div>{busy&&<p role="status" className="small-copy">正在读取…</p>}{error&&<p role="status" className="small-copy">{error}</p>}{!heading&&allLink}{!shelfPreview&&cursor&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void load(cursor)}>更多</button>}</section>;
}
