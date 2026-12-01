'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {ExternalLink} from 'lucide-react';
import {libraryApi} from '@/lib/library/api';
import {rssImageUrl,type SavedRssArticle} from '@/lib/library/rss';
import ContentCollection from './ContentCollection';
import styles from './rss.module.css';

const savedDay=(time:number)=>new Date(time).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'});
export default function ArticleManagement({onChanged,onOpenRss}:{onChanged:()=>void;onOpenRss:(href:string)=>void}){
 const [view,setView]=useState<'manual'|'rss'>('manual');
 useEffect(()=>{setView(new URLSearchParams(location.search).get('articleView')==='rss'?'rss':'manual');},[]);
 function choose(next:'manual'|'rss'){
  setView(next);const url=new URL(location.href);
  if(next==='rss')url.searchParams.set('articleView','rss');else url.searchParams.delete('articleView');
  history.replaceState(null,'',url);
 }
 return <>
  <nav className={styles.filters} aria-label="文章管理内容"><button aria-pressed={view==='manual'} onClick={()=>choose('manual')}>手动收藏</button><button aria-pressed={view==='rss'} onClick={()=>choose('rss')}>RSS 收藏</button></nav>
  {view==='manual'?<ContentCollection kind="article" onChanged={onChanged}/>:<FavoriteTimeline onOpenRss={onOpenRss}/>}
 </>;
}

function FavoriteTimeline({onOpenRss}:{onOpenRss:(href:string)=>void}){
 const [page,setPage]=useState(1),[revision,setRevision]=useState(0),[query,setQuery]=useState('');
 const [data,setData]=useState<{items:SavedRssArticle[];more:boolean}|null>(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError('');
  void libraryApi.rssSaved('starred',page,controller.signal).then(result=>{if(!controller.signal.aborted)setData(result);})
   .catch(()=>{if(!controller.signal.aborted)setError('收藏加载失败，请重试。');});
  return ()=>controller.abort();
 },[page,revision]);
 async function unstar(item:SavedRssArticle){
  if(busy)return;setBusy(true);setError('');
  try{
   await libraryApi.rssMark(item.sourceId,item.article,{starred:false});
   if(!live.current)return;
   if(data?.items.length===1&&page>1&&!data.more)setPage(v=>v-1);else setRevision(v=>v+1);
  }catch{if(live.current)setError('取消收藏失败，请重试。');}
  finally{if(live.current)setBusy(false);}
 }
 const term=query.trim().toLocaleLowerCase(),rows=data?.items.filter(({sourceTitle,article})=>!term||[sourceTitle,article.title].some(text=>text.toLocaleLowerCase().includes(term)))||[];
 return <section aria-label="RSS 收藏时间列表">
  <header className={styles.heading}><h1>RSS 收藏</h1><label className={styles.timelineSearch}>搜索本页收藏<input className={styles.search} type="search" value={query} onChange={event=>setQuery(event.target.value)}/></label></header>
  {error&&<p role="alert">{error} <button onClick={()=>setRevision(v=>v+1)}>重试</button></p>}
  {!data&&!error&&<p role="status">正在读取收藏…</p>}
  {data&&!rows.length&&<p>{term?'本页没有匹配的收藏。':'还没有 RSS 收藏。'}</p>}
  <ol className={styles.timeline}>{rows.map((item,index)=>{
   const {sourceId,sourceTitle,article,savedAt}=item,day=savedDay(savedAt);
   const query=new URLSearchParams({manageTab:'newsletters',rssSource:sourceId,rssArticle:article.id}),href='/bookshelf?'+query;
   const imageUrl=rssImageUrl(article.imageUrl||'',article.url);
   return <li key={JSON.stringify([sourceId,article.id])}>
    {(index===0||savedDay(rows[index-1].savedAt)!==day)&&<h2 className={styles.day}>{day}</h2>}
    <article className={styles.timelineRow}>
     <div>
      <small className={styles.meta}>{sourceTitle}</small>
      <h3><a className={styles.favoriteTitle} href={article.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{article.title}<ExternalLink size={14} aria-hidden="true"/></a></h3>
      {article.summary&&<p className={styles.summary}>{article.summary}</p>}
     </div>
     {imageUrl&&<img className={styles.thumbnail} src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event=>{event.currentTarget.hidden=true;}}/>}
     <div className={styles.actions}>
      <Link className={`quiet-link ${styles.favoriteSourceLink}`} href={href} onClick={event=>{if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onOpenRss(href);}}}>站内阅读</Link>
      <button className="quiet-link" disabled={busy} onClick={()=>void unstar(item)}>取消收藏</button>
     </div>
    </article>
   </li>;
  })}</ol>
  {data&&(page>1||data.more)&&<nav className="shelf-pagination" aria-label="RSS 收藏分页"><button disabled={page===1||busy} onClick={()=>setPage(v=>v-1)}>上一页</button><span>第 {page} 页</span><button disabled={!data.more||busy} onClick={()=>setPage(v=>v+1)}>下一页</button></nav>}
 </section>;
}
