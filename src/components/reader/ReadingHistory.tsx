'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {libraryApi} from '@/lib/library/api';
import type {SavedRssArticle} from '@/lib/library/rss';
import JournalPanel from '../JournalPanel';

export default function ReadingHistory({userId}:{userId:string}) {
 const [kind,setKind]=useState<'books'|'rss'>('books');
 return <section aria-label="过去阅读记录">
  <div className="reading-history-tabs" role="group" aria-label="阅读记录类型">
   <button aria-pressed={kind==='books'} onClick={()=>setKind('books')}>书籍</button>
   <button aria-pressed={kind==='rss'} onClick={()=>setKind('rss')}>订阅文章</button>
  </div>
  {kind==='books'?<JournalPanel userId={userId} bookOnly/>:<RssHistory/>}
 </section>;
}

function RssHistory() {
 const [page,setPage]=useState(1),[retry,setRetry]=useState(0);
 const [data,setData]=useState<{items:SavedRssArticle[];more:boolean}|null>(null),[error,setError]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError(false);
  void libraryApi.rssSaved('recent',page,controller.signal).then(result=>{if(!controller.signal.aborted)setData(result);})
   .catch(()=>{if(!controller.signal.aborted)setError(true);});
  return ()=>controller.abort();
 },[page,retry]);
 if(error)return <p role="alert">订阅文章的记录加载失败。 <button onClick={()=>setRetry(v=>v+1)}>重试</button></p>;
 if(!data)return <p role="status">正在读取记录…</p>;
 return <>
  {data.items.length===0&&<p>还没有读过订阅文章。</p>}
  <ul className="reading-history-list">{data.items.map(({sourceId,sourceTitle,article,openedAt})=>{
   const query=new URLSearchParams({manageTab:'newsletters',rssSource:sourceId,rssArticle:article.id});
   return <li key={JSON.stringify([sourceId,article.id])}><Link href={`/bookshelf?${query}`}>{article.title}</Link>
    <small>{sourceTitle}{openedAt?(' · '+new Date(openedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})):''}</small></li>;
  })}</ul>
  {(page>1||data.more)&&<nav className="shelf-pagination" aria-label="订阅文章记录分页">
   <button disabled={page===1} onClick={()=>setPage(v=>v-1)}>上一页</button><span>第 {page} 页</span><button disabled={!data.more} onClick={()=>setPage(v=>v+1)}>下一页</button>
  </nav>}
 </>;
}
