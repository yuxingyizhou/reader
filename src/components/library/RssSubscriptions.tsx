'use client';
import {clientId} from '@/lib/client-id';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Bookmark,ChevronDown,ExternalLink,Plus,RefreshCw,Rss,Settings2} from 'lucide-react';
import {libraryApi} from '@/lib/library/api';
import {OPENAI_RSS,RSS_FEED_MAX_MIB,rssImageUrl,type FeedArticle,type RssFeed,type RssFeedCursor,type RssFeedPage,type RssMark,type SavedRssArticle,type RssDeletePreview,type RssDeleteSelection,type RssCacheClearResult} from '@/lib/library/rss';
import type {LibraryContentItem} from '@/lib/library/models';
import Dialog from '../shared/Dialog';
import OverflowMenu from '../shared/OverflowMenu';
import RssArticleBody from './RssArticleBody';
import RssFeishuSettings from './RssFeishuSettings';
import RssOpmlDialog from './RssOpmlDialog';
import styles from './rss.module.css';

type Filter='all'|'unread'|'starred';
type Scope={source:string}|{group:string}|null;
type FeedResult={feed:RssFeed;marks:Map<string,RssMark>};
type Entry={sourceId:string;sourceTitle:string;article:FeedArticle;archived?:boolean;sourceUrl?:string|null};
type MarkPatch={read?:boolean;starred?:boolean;opened?:true};
const concurrentSources=4;
const articleBatch=60;
const emptyMark={readAt:null,starred:false};
const entryKey=(sourceId:string,articleId:string)=>JSON.stringify([sourceId,articleId]);
const dateLabel=(value:string)=>new Date(value).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'});
const today=()=>dateLabel(new Date().toISOString());
const groupName=(item:LibraryContentItem)=>item.category||'';
const rssError=(error:unknown)=>{
 const code=String(error);
 if(code.includes('RSS_UPSTREAM_BLOCKED'))return '来源网站拒绝了服务器请求，请稍后重试。';
 if(code.includes('RSS_INVALID_URL'))return '订阅地址不可用。请检查该来源的公开 HTTPS 地址。';
 if(code.includes('RSS_INVALID_FEED'))return '来源返回的内容无法识别为 RSS 或 Atom。';
 if(code.includes('RSS_SOURCE_GONE'))return '来源网站已移除这个订阅地址。';
 if(code.includes('RSS_UPSTREAM_FAILED'))return '来源网站暂时无法访问，请稍后重试。';
 if(code.includes('RSS_TOO_LARGE'))return `来源返回的订阅文件超过 ${RSS_FEED_MAX_MIB} MiB，无法更新。`;
 if(code.includes('RATE_LIMITED'))return '刷新过于频繁，请一分钟后再试。';
 if(code.includes('RSS_TIMEOUT'))return '订阅源连接超时，请稍后重试。';
 return '订阅暂时无法更新，请稍后重试。';
};

export default function RssSubscriptions({onChanged,onManageArticles}:{onChanged:()=>void;onManageArticles:()=>void}) {
 const [sources,setSources]=useState<LibraryContentItem[]|null>(null),[revision,setRevision]=useState(0);
 const [groupOptions,setGroupOptions]=useState<string[]>([]);
 const [filter,setFilter]=useState<Filter>('all'),[scope,setScope]=useState<Scope>(null),[query,setQuery]=useState('');
 const [sourcesOpen,setSourcesOpen]=useState(false);
 const listScroll=useRef(0),previewOpener=useRef<HTMLElement|null>(null);
 const [selected,setSelected]=useState<Entry|null>(null),[narrowReader,setNarrowReader]=useState(false);
 const [dialog,setDialog]=useState<'add'|'manage'|'opml'|null>(null);
 const [feeds,setFeeds]=useState<Record<string,FeedResult>>({}),[marks,setMarks]=useState<Record<string,Pick<RssMark,'readAt'|'starred'>>>({});
 const [articleLimit,setArticleLimit]=useState(articleBatch);
 const [clearingCache,setClearingCache]=useState(false),[cacheCleared,setCacheCleared]=useState(false);
 const [pendingFeeds,setPendingFeeds]=useState<Set<string>>(()=>new Set());
 const [refresh,setRefresh]=useState<{ids:string[];viewOnly?:boolean}>({ids:[]});
 const [stars,setStars]=useState<{items:SavedRssArticle[];more:boolean}|null>(null),[starPage,setStarPage]=useState(1),[starRevision,setStarRevision]=useState(0);
 const [starError,setStarError]=useState(''),[sourceError,setSourceError]=useState(''),[markError,setMarkError]=useState('');
 const [feedFailures,setFeedFailures]=useState<Record<string,{url:string;message:string}>>({});
 const [pendingMarks,setPendingMarks]=useState<Set<string>>(()=>new Set());
 const [failedMark,setFailedMark]=useState<{key:string;patch:MarkPatch}|null>(null);
 const saving=useRef(new Set<string>());
 const reader=useRef<HTMLElement>(null),articlePane=useRef<HTMLElement>(null),moreArticles=useRef<HTMLButtonElement>(null);
 const openedRequest=useRef<AbortController|null>(null);
 const feedRequest=useRef<AbortController|null>(null);
 const fetched=useRef<Record<string,FeedResult>>({}),attempted=useRef(new Map<string,string>()),lastRefresh=useRef(refresh),live=useRef(true);

 useEffect(()=>{live.current=true;return()=>{live.current=false;openedRequest.current?.abort();};},[]);
 useEffect(()=>{
  const controller=new AbortController();
  void libraryApi.rssGroups(controller.signal).then(rows=>{if(!controller.signal.aborted)setGroupOptions(rows.filter(row=>row.count>0).map(row=>row.name));}).catch(()=>{});
  return()=>controller.abort();
 },[revision]);
 useEffect(()=>{if(reader.current)reader.current.scrollTop=0;},[selected?.sourceId,selected?.article.id]);
 useEffect(()=>{
  const controller=new AbortController();setSourceError('');
  void libraryApi.rssSubscriptions(controller.signal).then(result=>{if(!controller.signal.aborted)setSources(result);})
   .catch(()=>{if(!controller.signal.aborted)setSourceError('订阅源加载失败，请重试。');});
  return()=>controller.abort();
 },[revision]);
 useEffect(()=>{
  const params=new URLSearchParams(location.search),sourceId=params.get('rssSource'),articleId=params.get('rssArticle');
  if(!sourceId||!articleId)return;
  const controller=new AbortController();
  openedRequest.current=controller;
  void libraryApi.rssArticle(sourceId,articleId,controller.signal).then(saved=>{
   if(controller.signal.aborted)return;
   setSelected(saved);setNarrowReader(true);
   setMarks(old=>({...old,[entryKey(sourceId,articleId)]:saved.mark}));
  }).catch(()=>{if(!controller.signal.aborted)setMarkError('这篇阅读记录暂时无法打开。');});
  return()=>controller.abort();
 },[]);
 useEffect(()=>{
  if(filter!=='starred')return;
  const controller=new AbortController();setStarError('');setStars(null);
  const timer=setTimeout(()=>void libraryApi.rssSaved('starred',starPage,controller.signal,query.trim()).then(result=>{
   if(!controller.signal.aborted)setStars(result);
  }).catch(()=>{if(!controller.signal.aborted)setStarError('收藏加载失败，请重试。');}),query.trim()?180:0);
  return()=>{clearTimeout(timer);controller.abort();};
 },[filter,starPage,starRevision,query]);

 const items=sources||[];
 const scoped=items.filter(item=>!scope||('source' in scope?item.id===scope.source:groupName(item)===scope.group));
 const active=scoped.filter(item=>item.status!=='paused'&&item.sourceUrl);
 const targetIds=JSON.stringify(items.filter(item=>item.status!=='paused'&&item.sourceUrl).map(item=>[item.id,item.sourceUrl]));
 const fetching=filter!=='starred'&&active.some(item=>pendingFeeds.has(item.id));

 useEffect(()=>{
  const controller=new AbortController();
  feedRequest.current=controller;
  const newRequest=refresh!==lastRefresh.current;
  const manualIds=new Set(newRequest?refresh.ids:[]);
  const viewOnly=newRequest&&refresh.viewOnly===true;
  lastRefresh.current=refresh;
  const pending=(JSON.parse(targetIds) as [string,string][]).filter(([id,url])=>
   manualIds.has(id)||attempted.current.get(id)!==url
  ).sort(([a],[b])=>Number(manualIds.has(b))-Number(manualIds.has(a)));
  setPendingFeeds(new Set(pending.map(([id])=>id)));
  let next=0;
  async function loadFeeds(){
   while(!controller.signal.aborted&&next<pending.length){
    const [id,url]=pending[next++];
    try{
     let cursor:RssFeedCursor|undefined;
     let result:FeedResult|undefined;
     do{
      const page=await libraryApi.rss(url,controller.signal,cursor?{before:cursor}:{refresh:manualIds.has(id),cacheOnly:viewOnly});
      const states=page.items.length?await libraryApi.rssMarks(id,page.items.map(item=>item.id),controller.signal):{items:[]};
      if(controller.signal.aborted)return;
      const articleStates=new Map(result?.marks);
      for(const state of states.items)articleStates.set(state.id,state);
      const previousItems=result?.feed.items??[];
      const seen=new Set(previousItems.map(article=>article.id));
      result={feed:{...page,supplemented:result?.feed.supplemented||page.supplemented,stale:result?.feed.stale||page.stale,items:[...previousItems,...page.items.filter(article=>!seen.has(article.id))]},marks:articleStates};
      fetched.current={...fetched.current,[id]:result};
      setFeeds(fetched.current);
      cursor=page.nextCursor;
     }while(cursor&&!controller.signal.aborted);
     setFeedFailures(previous=>{
      if(!previous[id])return previous;
      const copy={...previous};delete copy[id];return copy;
     });
    }catch(error){
     if(controller.signal.aborted)return;
     setFeedFailures(previous=>({...previous,[id]:{url,message:rssError(error)}}));
    }
    attempted.current.set(id,url);
    setPendingFeeds(previous=>{
     const copy=new Set(previous);copy.delete(id);return copy;
    });
   }
  }
  // Let a slow source occupy one slot while the others continue.
  void Promise.all(Array.from({length:Math.min(concurrentSources,pending.length)},loadFeeds));
  return()=>controller.abort();
 },[targetIds,refresh]);

 function resetArticleList(){
  setArticleLimit(articleBatch);
  if(articlePane.current)articlePane.current.scrollTop=0;
 }
 function pick(next:Scope,nextFilter:Filter='all'){
  openedRequest.current?.abort();
  setSourcesOpen(false);
  setScope(next);setFilter(nextFilter);resetArticleList();setQuery('');setStarPage(1);setSelected(null);setNarrowReader(false);setMarkError('');
 }
 function reload(){
  resetArticleList();
  if(filter==='starred')setStarRevision(value=>value+1);
  else{setCacheCleared(false);setRefresh({ids:active.map(item=>item.id)});}
 }
 function rangeSaved(){
  setCacheCleared(false);
  fetched.current={};
  attempted.current.clear();
  setFeeds({});
  setFeedFailures({});
  resetArticleList();
  setRefresh({ids:[],viewOnly:true});
 }
 async function clearCache(){
  const cacheable=items.filter(item=>item.sourceUrl);
  setClearingCache(true);
  try{
   const result=await libraryApi.clearRssCache(cacheable.map(item=>item.id));
   setCacheCleared(result.failed===0);
   return result;
  }finally{setClearingCache(false);}
 }
 function updateSources(){setRevision(value=>value+1);onChanged();}
 function removedSources(ids:string[],group:string|null,all:boolean){
  const removed=new Set(ids);
  if(items.some(item=>removed.has(item.id)))feedRequest.current?.abort();
  openedRequest.current?.abort();
  setSources(old=>old?.filter(item=>!removed.has(item.id))??null);
  const feeds={...fetched.current};
  for(const id of removed){delete feeds[id];attempted.current.delete(id);}
  fetched.current=feeds;setFeeds(feeds);
  if(all||scope&&('source' in scope?removed.has(scope.source):group===scope.group))pick(null);
  if(selected&&removed.has(selected.sourceId)){setSelected(null);setNarrowReader(false);}
  setStars(null);setStarRevision(value=>value+1);
  updateSources();
 }
 function markOf(entry:Entry){
  return marks[entryKey(entry.sourceId,entry.article.id)]||stars?.items.find(item=>item.sourceId===entry.sourceId&&item.article.id===entry.article.id)?.mark||feeds[entry.sourceId]?.marks.get(entry.article.id)||emptyMark;
 }
 async function changeMark(entry:Entry,patch:MarkPatch){
  const key=entryKey(entry.sourceId,entry.article.id);
  if(saving.current.has(key))return;
  saving.current.add(key);setPendingMarks(new Set(saving.current));setFailedMark(old=>old?.key===key?null:old);
  try{
   const mark=await libraryApi.rssMark(entry.sourceId,entry.article,patch);
   if(!live.current)return;
   setMarks(old=>({...old,[key]:mark}));
   if(entry.archived&&!mark.starred){setSelected(null);setNarrowReader(false);setStarRevision(value=>value+1);}
  }catch{if(live.current)setFailedMark({key,patch});}
  finally{saving.current.delete(key);if(live.current)setPendingMarks(new Set(saving.current));}
 }
 function open(entry:Entry){
  listScroll.current=window.scrollY;
  previewOpener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  openedRequest.current?.abort();setSelected(entry);setNarrowReader(true);
  if(entry.article.content){if(!entry.archived)void changeMark(entry,{opened:true});return;}
  const controller=new AbortController();openedRequest.current=controller;
  void libraryApi.rssArticle(entry.sourceId,entry.article.id,controller.signal).then(saved=>{
   if(controller.signal.aborted)return;
   setSelected(saved);
   if(!saved.archived)void changeMark(saved,{opened:true});
  }).catch(()=>{if(!controller.signal.aborted&&!entry.archived)void changeMark(entry,{opened:true});});
 }
 function backToArticles(){
  setNarrowReader(false);
  requestAnimationFrame(()=>{
   window.scrollTo(0,listScroll.current);
   if(previewOpener.current?.isConnected)previewOpener.current.focus({preventScroll:true});
   else document.getElementById('rss-article-search')?.focus({preventScroll:true});
  });
 }
 function subscribed(item:LibraryContentItem){
  setSources(old=>[item,...(old||[]).filter(source=>source.id!==item.id)]);
  setDialog(null);pick({source:item.id});updateSources();
 }
 function sourceChanged(item:LibraryContentItem,removed:boolean){
  if(removed){
   if(scope&&'source' in scope&&scope.source===item.id)pick(null);
   if(selected?.sourceId===item.id){setSelected(null);setNarrowReader(false);}
   setStars(null);setStarRevision(value=>value+1);
  }
  updateSources();
 }

 const groups=new Map<string,LibraryContentItem[]>();
 for(const item of items){const group=groupName(item),list=groups.get(group);if(list)list.push(item);else groups.set(group,[item]);}
 const loaded=active.filter(item=>feeds[item.id]);
 const entries:Entry[]=filter==='starred'?(stars?.items||[]):loaded.flatMap(item=>(feeds[item.id]?.feed.items||[]).map(article=>({sourceId:item.id,sourceTitle:item.title,article})));
 const search=query.trim().toLocaleLowerCase();
 const visible=entries.filter(entry=>{
  const mark=markOf(entry);
  if(filter==='unread'&&mark.readAt)return false;
  if(filter==='starred'&&marks[entryKey(entry.sourceId,entry.article.id)]?.starred===false)return false;
  return filter==='starred'||!search||[entry.article.title,entry.sourceTitle,entry.article.summary].some(text=>text.toLocaleLowerCase().includes(search));
 });
 if(filter!=='starred')visible.sort((a,b)=>(b.article.publishedAt||'').localeCompare(a.article.publishedAt||''));
 const hasMoreArticles=filter!=='starred'&&visible.length>articleLimit;
 useEffect(()=>{
  const button=moreArticles.current;
  if(!hasMoreArticles||!button||typeof IntersectionObserver==='undefined')return;
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)){
    observer.disconnect();
    setArticleLimit(value=>value+articleBatch);
   }
  });
  observer.observe(button);
  return()=>observer.disconnect();
 },[hasMoreArticles,articleLimit]);
 const title=filter==='starred'?'收藏':scope&&'source'in scope?scoped[0]?.title||'订阅源':scope&&'group'in scope?scope.group||'未分组':filter==='unread'?'未读文章':'全部文章';
 const selectedMark=selected?markOf(selected):null;
 const selectedKey=selected?entryKey(selected.sourceId,selected.article.id):'';
 const markBusy=pendingMarks.has(selectedKey);
 const failures=filter==='starred'?[]:active.flatMap(source=>{
  const failure=feedFailures[source.id];
  return failure&&failure.url===source.sourceUrl?[{id:source.id,title:source.title,message:failure.message}]:[];
 });
 const supplemented=filter==="starred"?0:loaded.filter(source=>feeds[source.id]?.feed.supplemented).length;
 const cachedSources=filter==='starred'?0:loaded.filter(source=>feeds[source.id]?.feed.stale).length;
 const hasFeedError=filter==='starred'?Boolean(starError):failures.length>0;
 const unread=(source:LibraryContentItem)=>{
  const data=feeds[source.id];if(!data||source.status==='paused')return undefined;
  return data.feed.items.filter(article=>!markOf({sourceId:source.id,sourceTitle:source.title,article}).readAt).length;
 };

 return <section className={styles.page}>
  <header className={styles.heading}>
   <h1>RSS 订阅</h1>
   <div className={styles.actions}><button className="button secondary" aria-label="订阅源管理" title="订阅源管理" onClick={()=>setDialog('manage')}><Settings2 size={16}/></button>
    <button className="button secondary" onClick={()=>setDialog('opml')}>导入 OPML</button>
    <button className="button primary" onClick={()=>setDialog('add')}><Plus size={17}/>添加订阅</button></div>
  </header>
  {sourceError&&<p role="alert">{sourceError} <button onClick={updateSources}>重试</button></p>}
  {markError&&<p role="alert">{markError}</p>}
  {sources?.length===0?<div className={styles.empty}><p>还没有 RSS 订阅。</p><button className="quiet-link" onClick={()=>setDialog('add')}>试用 OpenAI 官方 RSS →</button></div>:null}
  <div className={styles.layout} data-preview={narrowReader} data-sources={sourcesOpen}>
   <button className={styles.sourceToggle} type="button" aria-expanded={sourcesOpen} aria-controls="rss-source-list" onClick={()=>setSourcesOpen(value=>!value)}>{sourcesOpen?'关闭订阅源':'订阅源与筛选'}</button>
   <aside id="rss-source-list" className={styles.sidebar} aria-label="订阅源与筛选">
    <nav className={styles.filters} aria-label="文章筛选">
     {([['all','全部'],['unread','未读'],['starred','收藏']] as const).map(([id,label])=><button key={id} aria-pressed={filter===id&&!scope} onClick={()=>pick(null,id)}>{label}</button>)}
    </nav>
    <Link href="/bookshelf?manageTab=articles&articleView=rss" className="quiet-link" onClick={event=>{if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onManageArticles();}}}>管理收藏</Link>
    {Array.from(groups.entries()).sort(([a],[b])=>a.localeCompare(b,'zh-CN')).map(([group,list])=><details key={group} className={styles.group} open>
     <summary><ChevronDown size={14} aria-hidden="true"/>{group||'未分组'}</summary>
     {list.length>1&&group&&<button className={styles.source} aria-pressed={Boolean(scope&&'group'in scope&&scope.group===group)} onClick={()=>pick({group})}>浏览分组</button>}
     {list.map(item=><button className={styles.source} key={item.id} aria-pressed={Boolean(scope&&'source'in scope&&scope.source===item.id)}
      onClick={()=>pick({source:item.id},filter==='unread'?'unread':'all')}>
      <SourceAvatar feed={feeds[item.id]?.feed}/><span>{item.title}</span>
      {item.status==='paused'?<small>已暂停</small>:unread(item)!==undefined?<small aria-label={`未读 ${unread(item)} 篇`}>{unread(item)}</small>:null}
     </button>)}
    </details>)}

   </aside>
   <section ref={articlePane} className={styles.articlePane} aria-label="订阅文章">
    <header className={styles.streamHeading}><h2>{title}</h2>
     <button className={styles.iconButton} type="button" aria-label="刷新文章" disabled={fetching||clearingCache||filter!=='starred'&&!active.length} onClick={reload}><RefreshCw size={17}/></button>
    </header>
    <input id="rss-article-search" className={styles.search} type="search" aria-label="搜索文章" placeholder={filter==='starred'?'搜索全部收藏':'搜索文章'} maxLength={120} value={query} onChange={event=>{setQuery(event.target.value);setStarPage(1);setArticleLimit(articleBatch);}}/>
    {fetching&&<p role="status" className={styles.meta}>正在更新订阅…</p>}
    {cacheCleared&&!fetching&&filter!=='starred'&&active.length>0&&
     <p role="status" className={styles.meta}>刷新缓存已清除，点击刷新可检查新文章。</p>}
    {supplemented>0&&<p role="status" className={styles.meta}>{supplemented} 个订阅源已由手机补全</p>}
    {cachedSources>0&&<p role="status" className={styles.meta}>{cachedSources===1?'服务器未能刷新 1 个订阅源，已显示可用文章。':`服务器未能刷新 ${cachedSources} 个订阅源，已显示可用文章。`}</p>}
    {filter==='starred'&&starError&&<p className={styles.feedWarning} role="alert">{starError}</p>}
    {failures.length===1&&<p className={styles.feedWarning} role="alert"><strong>{failures[0].title}</strong> · {failures[0].message}</p>}
    {failures.length>1&&<details className={styles.feedWarning}>
     <summary>{failures.length} 个订阅源未能更新</summary>
     <ul>{failures.map(failure=><li key={failure.id}><strong>{failure.title}</strong> · {failure.message}</li>)}</ul>
    </details>}
    {!fetching&&!hasFeedError&&scoped.length===1&&scoped[0].status==='paused'&&<p>订阅已暂停，可在订阅源管理恢复。</p>}
    {!fetching&&!hasFeedError&&!visible.length&&(filter==='starred'?Boolean(stars):Boolean(loaded.length))&&<p className={styles.meta}>{search?'没有匹配的文章。':filter==='starred'?'还没有收藏文章。':filter==='unread'?'当前文章已读完。':'订阅源暂时没有文章。'}</p>}
    <ul className={styles.articles}>{visible.slice(0,filter==='starred'?undefined:articleLimit).map((entry,index)=>{
     const key=entryKey(entry.sourceId,entry.article.id),mark=markOf(entry);
     const date=entry.article.publishedAt&&dateLabel(entry.article.publishedAt),previous=visible[index-1]?.article.publishedAt;
     const image=rssImageUrl(entry.article.imageUrl||'',entry.article.url);
     return <li key={key}>{filter!=='starred'&&date&&(!previous||dateLabel(previous)!==date)&&<div className={styles.day}>{date===today()?'今天':date}</div>}
     <button className={styles.articleRow} aria-pressed={key===selectedKey} onClick={()=>open(entry)}>
      <span className={styles.rowCopy}><strong>{!mark.readAt&&<span className={styles.unreadDot} aria-label="未读"/>}{entry.article.title}</strong>
       {entry.article.summary&&<span className={styles.summary}>{entry.article.summary}</span>}
       <small>{entry.sourceTitle}{entry.article.publishedAt&&` · ${dateLabel(entry.article.publishedAt)}`}</small></span>
      {image&&<img className={styles.thumbnail} src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event=>{event.currentTarget.hidden=true;}}/>}
     </button>
     {filter==='starred'&&<a className={`quiet-link ${styles.favoriteSourceLink}`} href={entry.article.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink size={14} aria-hidden="true"/>原文链接</a>}
     </li>;
    })}</ul>
    {hasMoreArticles&&<button ref={moreArticles} className="button secondary" onClick={()=>setArticleLimit(value=>value+articleBatch)}>显示更多文章</button>}
    {filter==='starred'&&stars&&(starPage>1||stars.more)&&<nav className="shelf-pagination" aria-label="收藏分页"><button disabled={starPage===1} onClick={()=>setStarPage(v=>v-1)}>上一页</button><span>第 {starPage} 页</span><button disabled={!stars.more} onClick={()=>setStarPage(v=>v+1)}>下一页</button></nav>}
   </section>
   <section ref={reader} className={styles.reader} aria-label="文章预览">
    {selected&&selectedMark?<article>
     <button className={styles.back} onClick={backToArticles}>← 返回文章列表</button>
     <div className={styles.meta}>{items.find(item=>item.id===selected.sourceId)?.title||selected.sourceTitle}{selected.article.publishedAt&&` · ${dateLabel(selected.article.publishedAt)}`}{selected.archived&&selected.sourceUrl&&<> · <a href={selected.sourceUrl} target="_blank" rel="noopener noreferrer">来源</a></>}</div>
     <h2>{selected.article.title}</h2>
     <div className={`${styles.actions} ${styles.readerToolbar}`} aria-busy={markBusy}>
      <button className="button secondary" disabled={markBusy} aria-pressed={selectedMark.starred} onClick={()=>void changeMark(selected,{starred:!selectedMark.starred})}><Bookmark size={15}/>{selectedMark.starred?'取消收藏':'收藏文章'}</button>
      {!selected.archived&&<button className="button secondary" disabled={markBusy} onClick={()=>void changeMark(selected,{read:!selectedMark.readAt})}>{selectedMark.readAt?'标为未读':'标为已读'}</button>}
      <a className="button secondary" href={selected.article.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
       <ExternalLink size={15} aria-hidden="true"/>前往原站
      </a>
     </div>
     {failedMark?.key===selectedKey&&<p role="alert">文章状态保存失败。 <button className="quiet-link" onClick={()=>void changeMark(selected,failedMark.patch)}>重试</button></p>}
     <RssArticleBody key={entryKey(selected.sourceId,selected.article.id)} article={selected.article}/>
    </article>:<p className={styles.meta}>选择一篇文章阅读。</p>}
   </section>
  </div>
  {dialog==='add'&&<AddSubscription groups={[...new Set([...groupOptions,...groups.keys()])].filter(Boolean)} onClose={()=>setDialog(null)} onSaved={subscribed}/>}
  {dialog==='opml'&&<RssOpmlDialog onClose={()=>setDialog(null)} onImported={updateSources}/>}
  {dialog==='manage'&&<SourceManager onClose={()=>setDialog(null)} onChanged={sourceChanged} onRangeSaved={rangeSaved}
   onCacheClear={clearCache} onRemoved={removedSources} hasSubscriptions={items.length>0} hasCacheableSources={items.some(item=>item.sourceUrl)}/>}
 </section>;
}

function SourceAvatar({feed}:{feed?:RssFeed}){
 const [failed,setFailed]=useState('');
 const icon=feed?rssImageUrl(feed.iconUrl||'/favicon.ico',feed.siteUrl||feed.url):undefined;
 return icon&&icon!==failed?<img key={icon} className={styles.avatar} src={icon} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(icon)}/>:<Rss size={16} aria-hidden="true"/>;
}

function AddSubscription({groups,onClose,onSaved}:{groups:string[];onClose:()=>void;onSaved:(item:LibraryContentItem)=>void}){
 const [url,setUrl]=useState(OPENAI_RSS),[name,setName]=useState(''),[group,setGroup]=useState(''),[feed,setFeed]=useState<RssFeedPage|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const controller=useRef<AbortController|null>(null),requestId=useRef('');
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function preview(){
  const request=new AbortController();controller.current=request;
  setFeed(null);setError('');setBusy(true);
  try{const result=await libraryApi.rss(url,request.signal);if(!request.signal.aborted){requestId.current=clientId();setFeed(result);setName(result.title);}}
  catch(error){if(!request.signal.aborted)setError(rssError(error));}finally{if(!request.signal.aborted)setBusy(false);}
 }
 async function save(){
  if(!feed||busy)return;setBusy(true);setError('');
  try{const item=await libraryApi.createContent({kind:'newsletter',title:name.trim()||feed.title,sourceUrl:feed.url,description:feed.description||null,category:group.trim()||null,status:'following'},requestId.current);onSaved(item);}
  catch{setError('订阅保存失败，请重试。');}finally{setBusy(false);}
 }
 return <Dialog label="添加 RSS 订阅" header={<h2>添加 RSS 订阅</h2>} onClose={()=>{if(!busy)onClose();}} closeDisabled={busy}
  footer={<><button className="button secondary" disabled={busy} onClick={onClose}>取消</button>{feed&&<button className="button primary" disabled={busy} onClick={()=>void save()}>确认订阅</button>}</>}>
  <form onSubmit={event=>{event.preventDefault();void preview();}}>
   <label className="field">RSS 地址<input type="url" required maxLength={2000} disabled={busy} value={url} onChange={event=>{setUrl(event.target.value);setFeed(null);setError('');}}/></label>
   <label className="field">分组<input list="rss-groups" maxLength={80} disabled={busy} value={group} onChange={event=>{setGroup(event.target.value);requestId.current=clientId();}} placeholder="未分组"/></label>
   <datalist id="rss-groups">{groups.map(value=><option key={value} value={value}/>)}</datalist>
   <button className="button secondary" disabled={busy}>{busy?'处理中…':'预览订阅'}</button>
  </form>
  {error&&<p role="alert">{error}</p>}
  {feed&&<div className={styles.addPreview}><h3>{feed.title}</h3><label className="field">订阅名称<input value={name} maxLength={300} disabled={busy} onChange={event=>{setName(event.target.value);requestId.current=clientId();}}/></label><ul>{feed.items.slice(0,3).map(article=><li key={article.id}>{article.title}</li>)}</ul></div>}
 </Dialog>;
}

function SourceManager({onClose,onChanged,onRangeSaved,onCacheClear,onRemoved,hasSubscriptions,hasCacheableSources}:{
 onClose:()=>void;onChanged:(item:LibraryContentItem,removed:boolean)=>void;onRangeSaved:()=>void;
 onCacheClear:()=>Promise<RssCacheClearResult>;onRemoved:(ids:string[],group:string|null,all:boolean)=>void;
 hasSubscriptions:boolean;hasCacheableSources:boolean
}){
 const [editing,setEditing]=useState<LibraryContentItem|null>(null),[name,setName]=useState(''),[group,setGroup]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [sources,setSources]=useState<LibraryContentItem[]|null>(null),[groups,setGroups]=useState<{name:string;count:number}[]>([]);
 const [category,setCategory]=useState(''),[search,setSearch]=useState(''),[listRevision,setListRevision]=useState(0);
 const [selecting,setSelecting]=useState(false),[checked,setChecked]=useState<string[]>([]),[all,setAll]=useState(false);
 const [deletion,setDeletion]=useState<{selection:RssDeleteSelection;preview:RssDeletePreview;requestId:string}|null>(null);
 const [keep,setKeep]=useState<boolean|null>(null),[notice,setNotice]=useState('');
 const selectButton=useRef<HTMLButtonElement>(null),deleteOpener=useRef<HTMLElement|null>(null);
 const sourceList=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(sourceList.current)sourceList.current.scrollTop=0;},[search,category]);
 const [loading,setLoading]=useState(true),[listError,setListError]=useState(''),[groupError,setGroupError]=useState('');
 const [savedDays,setSavedDays]=useState<number|null|undefined>(undefined),[days,setDays]=useState(''),[rangeError,setRangeError]=useState(''),[rangeRequest,setRangeRequest]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setGroupError('');
  void libraryApi.rssGroups(controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   setGroups(result);
   setCategory(previous=>previous&&result.some(item=>item.count>0&&item.name===previous)?previous:'');
  }).catch(()=>{if(!controller.signal.aborted)setGroupError('分类加载失败。');});
  return()=>controller.abort();
 },[listRevision]);
 useEffect(()=>{
  const controller=new AbortController();
  setLoading(true);setListError('');
  const timer=setTimeout(()=>void libraryApi.rssSubscriptions(controller.signal,search,category).then(result=>{
   if(!controller.signal.aborted)setSources(result);
  }).catch(()=>{if(!controller.signal.aborted)setListError('订阅源加载失败。');})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);}),search?160:0);
  return()=>{clearTimeout(timer);controller.abort();};
 },[search,category,listRevision]);
 useEffect(()=>{
  const controller=new AbortController();
  void libraryApi.rssSettings(controller.signal).then(({days})=>{
   if(!controller.signal.aborted){setSavedDays(days);setDays(days===null?'':String(days));}
  }).catch(()=>{if(!controller.signal.aborted)setRangeError('显示范围读取失败。');});
  return()=>controller.abort();
 },[rangeRequest]);
 const range=days===''?null:Number(days);
 const canSaveRange=!busy&&savedDays!==undefined&&range!==savedDays&&(range===null||Number.isSafeInteger(range)&&range>=1);
 async function saveRange(){
  if(!canSaveRange)return;
  setBusy(true);setRangeError('');
  try{
   const {days:updated}=await libraryApi.saveRssSettings(range);
   setSavedDays(updated);setDays(updated===null?'':String(updated));onRangeSaved();
  }catch{setRangeError('显示范围保存失败，请重试。');}
  finally{setBusy(false);}
 }
 async function update(item:LibraryContentItem,action:'group'|'toggle'){
  if(busy)return;
  setBusy(true);setError('');
  try{
   await libraryApi.updateContent(item.id,action==='group'?{expectedRevision:item.revision,title:name.trim()||item.title,category:group.trim()||null}:{expectedRevision:item.revision,status:item.status==='paused'?'following':'paused'});
   setEditing(null);setListRevision(value=>value+1);onChanged(item,false);
  }catch{setError('订阅源修改失败，请刷新列表后重试。');}finally{setBusy(false);}
 }
 async function clearCache(){
  if(busy)return;
  setBusy(true);setNotice('');setError('');
  try{
   const result=await onCacheClear();
   if(result.failed)setError(`${result.failed} 个来源的缓存清除失败，请重试。`);
   else setNotice('刷新缓存已清除。');
  }catch{setError('暂时无法清除文章缓存，请重试。');}
  finally{setBusy(false);}
 }
 function clearSelection(){setChecked([]);setAll(false);}
 function closePreview(opener=true){
  setDeletion(null);setKeep(null);setError('');
  requestAnimationFrame(()=>{
   if(opener&&deleteOpener.current?.isConnected)deleteOpener.current.focus();
   else selectButton.current?.focus();
  });
 }
 async function preview(selection:RssDeleteSelection,rememberOpener=true){
  if(rememberOpener)deleteOpener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  setBusy(true);setError('');setKeep(null);setNotice('');
  try{
   const result=await libraryApi.previewRssDelete(selection);
   setDeletion({selection,preview:result,requestId:clientId()});
  }catch{setDeletion(null);setError('删除范围无法读取，请刷新筛选结果后重试。');setListRevision(value=>value+1);}
  finally{setBusy(false);}
 }
 async function confirmDeletion(){
  if(!deletion||busy||(deletion.preview.starred>0&&keep===null))return;
  const {selection,preview:current,requestId}=deletion;
  setBusy(true);setError('');
  try{
   const result=await libraryApi.confirmRssDelete(selection,current.token,keep===true,requestId);
   const group='group' in selection?selection.group:null;
   const allDeleted='all' in selection;
   if(group||allDeleted)setCategory('');
   if(allDeleted)setSearch('');
   setEditing(null);clearSelection();setSelecting(false);
   closePreview(false);setListRevision(value=>value+1);onRemoved(result.removedIds,group,allDeleted);
   setNotice('emptyGroups' in selection?'空分类已清理。':`已删除 ${result.sources} 个订阅，保留 ${result.kept} 篇收藏。`);
  }catch(cause){
   if(String(cause).includes('RSS_DELETE_CHANGED')){
    await preview(selection,false);
    setError('删除范围已变化，请核对新的数量后再次确认。');
   }else setError('暂时无法确认删除结果，请重试。');
  }finally{setBusy(false);}
 }
 if(deletion){
  const {selection,preview:current}=deletion;
  const title='emptyGroups' in selection?'清理空分类':'all' in selection?'删除全部订阅':'group' in selection?`删除整个分类「${selection.group}」`:'删除订阅';
  return <Dialog label={title} header={<h2>{title}</h2>} closeDisabled={busy} onClose={()=>{if(!busy)closePreview();}}
   footer={<><button type="button" autoFocus className="button secondary" disabled={busy} onClick={()=>closePreview()}>取消</button>
    <button type="button" className="button primary" disabled={busy||(current.starred>0&&keep===null)} onClick={()=>void confirmDeletion()}>确认删除</button></>}>
   {'all' in selection&&<p>将退订所有来源，包含已暂停的订阅。此操作无法撤销。</p>}
   {'emptyGroups' in selection?<p>将清理 {current.emptyGroups} 个空分类。保留所有订阅、文章和收藏。</p>:<p>涉及 {current.sources} 个订阅、{current.history} 篇已保存文章，其中 {current.starred} 篇已收藏。</p>}
   {current.sample.length>0&&<ul>{current.sample.map((name,index)=><li key={index}>{name}</li>)}</ul>}
   {current.published>0&&<p>公开书库将撤下其中 {current.published} 个订阅。</p>}
   {current.starred>0&&<fieldset disabled={busy}><legend>已收藏的文章</legend>
    <label><input type="radio" name="rss-keep" checked={keep===true} onChange={()=>setKeep(true)}/> 保留 {current.starred} 篇收藏，删除其余记录</label>
    <label><input type="radio" name="rss-keep" checked={keep===false} onChange={()=>setKeep(false)}/> 一并删除收藏</label>
   </fieldset>}
   {error&&<p role="alert">{error}</p>}
  </Dialog>;
 }
 return <Dialog label="订阅源管理" header={<h2>订阅源管理</h2>} closeDisabled={busy} onClose={()=>{if(!busy)onClose();}}>
  <form className={styles.rangeSettings} onSubmit={event=>{event.preventDefault();void saveRange();}}>
   <label>文章显示范围（天）<input className={styles.search} type="number" inputMode="numeric" min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={days} placeholder="不限" disabled={busy||savedDays===undefined} onChange={event=>setDays(event.target.value)}/></label>
   <button className="button secondary" disabled={!canSaveRange}>保存范围</button>
   <p className={styles.meta}>留空显示全部已收录文章。</p>
   {rangeError&&<p role="alert">{rangeError}{savedDays===undefined&&<> <button type="button" onClick={()=>{setRangeError('');setRangeRequest(value=>value+1);}}>重试</button></>}</p>}
  </form>
  <RssFeishuSettings/>
  <div className={`${styles.actions} ${styles.manageMaintenance}`}>
   <button className="button secondary" type="button" disabled={busy||!hasCacheableSources} onClick={()=>void clearCache()}>清除刷新缓存</button>
   {groups.some(item=>item.count===0)&&<button className="button secondary" type="button" disabled={busy} onClick={()=>void preview({emptyGroups:true})}>清理空分类（{groups.filter(item=>item.count===0).length}）</button>}
   <button className={`button secondary ${styles.deleteAll}`} type="button" disabled={busy||!hasSubscriptions}
    onClick={()=>void preview({all:true})}>删除全部订阅</button>
  </div>
  <div className={styles.manageFilters}>
   <input type="search" aria-label="搜索订阅源" className={styles.search} placeholder="搜索订阅源" maxLength={120} value={search} disabled={busy} onChange={event=>{
    setSearch(event.target.value);setEditing(null);clearSelection();
   }}/>
   {groups.length>0&&<label className={styles.feishuField}><select aria-label="管理分类" value={category} disabled={busy} onChange={event=>{
    setCategory(event.target.value);setEditing(null);clearSelection();
   }}>
    <option value="">全部分类</option>
    {groups.filter(item=>item.count>0).map(item=><option value={item.name} key={item.name}>{item.name}（{item.count}）</option>)}
   </select></label>}
   <button ref={selectButton} type="button" className="button secondary" disabled={busy} aria-pressed={selecting} onClick={()=>{setSelecting(!selecting);setEditing(null);clearSelection();}}>{selecting?'结束选择':'选择订阅'}</button>
   {category&&<button className="button secondary" type="button" disabled={busy} onClick={()=>void preview({group:category})}>删除整个分类</button>}
  </div>
  {notice&&<p role="status">{notice}</p>}
  {selecting&&<div className={styles.actions} role="group" aria-label="删除所选订阅">
   <label><input type="checkbox" checked={all} disabled={busy||loading||!sources?.length} onChange={event=>{setAll(event.target.checked);setChecked([]);}}/>选中全部筛选结果（{sources?.length??0}）</label>
   <span role="status">已选 {all?sources?.length:checked.length} 个</span>
   <button className="button secondary" type="button" disabled={busy||loading||(!all&&!checked.length)}
    onClick={()=>void preview(all?{filter:{category,query:search.trim()}}:{ids:checked})}>删除所选</button>
  </div>}
  {(listError||groupError)&&<p role="alert">{listError||groupError} <button onClick={()=>setListRevision(value=>value+1)}>重试</button></p>}
  {loading&&<p role="status">正在读取订阅源…</p>}
  {!loading&&!listError&&sources?.length===0&&<p>{search||category?'没有匹配的订阅源。':'还没有订阅源。'}</p>}
  {error&&<p role="alert">{error}</p>}
  {!listError&&!!sources?.length&&<div ref={sourceList} className={styles.manageList} role="region" aria-label="订阅源列表" tabIndex={0} aria-busy={loading}>
  {sources.map(item=><article key={item.id} className={styles.manageRow}>
   <div className={styles.manageIdentity}>
    {selecting?<label><input type="checkbox" checked={all||checked.includes(item.id)} disabled={busy||loading||all} onChange={event=>setChecked(previous=>event.target.checked?[...previous,item.id]:previous.filter(id=>id!==item.id))}/> {item.title}</label>:<strong>{item.title}</strong>}
    <p className={styles.meta}>{item.category||'未分组'} · {item.status==='paused'?'已暂停':'订阅中'}</p>
   </div>
   {editing?.id===item.id?<form onSubmit={event=>{event.preventDefault();void update(item,'group');}}>
    <label className="field">订阅名称<input value={name} maxLength={300} disabled={busy||loading} onChange={event=>setName(event.target.value)}/></label>
    <label className="field">分组<input value={group} maxLength={80} disabled={busy||loading} onChange={event=>setGroup(event.target.value)} placeholder="留空为未分组"/></label>
    <div className={styles.actions}><button className="button primary" disabled={busy||loading}>保存订阅源</button><button type="button" disabled={busy||loading} onClick={()=>setEditing(null)}>取消</button></div>
   </form>:!selecting&&<div className={`${styles.actions} ${styles.manageActions}`}><OverflowMenu scrollBoundary={sourceList} label={`${item.title}的操作`} items={[
    {label:'编辑名称和分组',disabled:busy,action:()=>{setName(item.title);setGroup(item.category||'');setEditing(item);}},
    {label:item.status==='paused'?'恢复':'暂停',disabled:busy,action:()=>void update(item,'toggle')},
    {label:'取消订阅',disabled:busy,danger:true,action:()=>void preview({ids:[item.id]})}
   ]}/></div>}
  </article>)}
  </div>}

 </Dialog>;
}
