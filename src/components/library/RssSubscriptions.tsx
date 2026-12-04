'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Bookmark,ChevronDown,ExternalLink,Plus,RefreshCw,Rss,Settings2} from 'lucide-react';
import {libraryApi} from '@/lib/library/api';
import {OPENAI_RSS,rssImageUrl,type FeedArticle,type RssFeed,type RssMark,type SavedRssArticle,type RssDeletePreview,type RssDeleteSelection} from '@/lib/library/rss';
import type {LibraryContentItem} from '@/lib/library/models';
import Dialog from '../bookshelf/Dialog';
import OverflowMenu from '../OverflowMenu';
import RssArticleBody from './RssArticleBody';
import RssFeishuSettings from './RssFeishuSettings';
import RssOpmlDialog from './RssOpmlDialog';
import styles from './rss.module.css';

type Filter='all'|'unread'|'starred';
type Scope={source:string}|{group:string}|null;
type FeedResult={feed:RssFeed;marks:RssMark[]};
type Entry={sourceId:string;sourceTitle:string;article:FeedArticle;archived?:boolean;sourceUrl?:string|null};
type MarkPatch={read?:boolean;starred?:boolean;opened?:true};
type SubscriptionPage={items:LibraryContentItem[];total:number;page:number;pages:number};
const batchSize=4;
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
 if(code.includes('RSS_TOO_LARGE'))return '订阅源超过 2 MB。';
 if(code.includes('RATE_LIMITED'))return '刷新过于频繁，请一分钟后再试。';
 if(code.includes('RSS_TIMEOUT'))return '订阅源连接超时，请稍后重试。';
 return '订阅暂时无法更新，请稍后重试。';
};

export default function RssSubscriptions({onChanged,onManageArticles}:{onChanged:()=>void;onManageArticles:()=>void}) {
 const [sources,setSources]=useState<SubscriptionPage|null>(null),[sourcePage,setSourcePage]=useState(1),[revision,setRevision]=useState(0);
 const [groupOptions,setGroupOptions]=useState<string[]>([]);
 const [filter,setFilter]=useState<Filter>('all'),[scope,setScope]=useState<Scope>(null),[query,setQuery]=useState('');
 const [sourcesOpen,setSourcesOpen]=useState(false);
 const listScroll=useRef(0),previewOpener=useRef<HTMLElement|null>(null);
 const [selected,setSelected]=useState<Entry|null>(null),[narrowReader,setNarrowReader]=useState(false);
 const [dialog,setDialog]=useState<'add'|'manage'|'opml'|null>(null);
 const [feeds,setFeeds]=useState<Record<string,FeedResult>>({}),[marks,setMarks]=useState<Record<string,Pick<RssMark,'readAt'|'starred'>>>({});
 const [count,setCount]=useState(batchSize),[fetching,setFetching]=useState(false),[refresh,setRefresh]=useState(0);
 const [stars,setStars]=useState<{items:SavedRssArticle[];more:boolean}|null>(null),[starPage,setStarPage]=useState(1),[starRevision,setStarRevision]=useState(0);
 const [starError,setStarError]=useState(''),[sourceError,setSourceError]=useState(''),[markError,setMarkError]=useState('');
 const [feedFailures,setFeedFailures]=useState<Record<string,{url:string;message:string}>>({});
 const [pendingMarks,setPendingMarks]=useState<Set<string>>(()=>new Set());
 const [failedMark,setFailedMark]=useState<{key:string;patch:MarkPatch}|null>(null);
 const saving=useRef(new Set<string>());
 const reader=useRef<HTMLElement>(null),openedRequest=useRef<AbortController|null>(null);
 const feedRequest=useRef<AbortController|null>(null);
 const fetched=useRef<Record<string,FeedResult>>({}),attempted=useRef(new Set<string>()),lastRefresh=useRef(0),live=useRef(true);

 useEffect(()=>{live.current=true;return()=>{live.current=false;openedRequest.current?.abort();};},[]);
 useEffect(()=>{
  const controller=new AbortController();
  void libraryApi.rssGroups(controller.signal).then(rows=>{if(!controller.signal.aborted)setGroupOptions(rows.map(row=>row.name));}).catch(()=>{});
  return()=>controller.abort();
 },[revision]);
 useEffect(()=>{if(reader.current)reader.current.scrollTop=0;},[selected?.sourceId,selected?.article.id]);
 useEffect(()=>{
  let active=true;setSourceError('');
  void libraryApi.content('newsletter',sourcePage).then(result=>{if(active)setSources(result);})
   .catch(()=>{if(active)setSourceError('订阅源加载失败，请重试。');});
  return()=>{active=false;};
 },[sourcePage,revision]);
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

 const items=sources?.items||[];
 const scoped=items.filter(item=>!scope||('source' in scope?item.id===scope.source:groupName(item)===scope.group));
 const active=scoped.filter(item=>item.status!=='paused'&&item.sourceUrl);
 const targets=active.slice(0,count);
 const targetIds=JSON.stringify(targets.map(item=>[item.id,item.sourceUrl]));

 useEffect(()=>{
  if(filter==='starred'){setFetching(false);return;}
  const controller=new AbortController();
  feedRequest.current=controller;
  const force=refresh!==lastRefresh.current;
  const pending=(JSON.parse(targetIds) as [string,string][]).filter(([id,url])=>force||fetched.current[id]?.feed.url!==url)
   .sort(([a],[b])=>Number(attempted.current.has(a))-Number(attempted.current.has(b))).slice(0,batchSize);
  if(!pending.length){setFetching(false);return;}
  setFetching(true);
  void (async()=>{
   const failures:Record<string,{url:string;message:string}>={};
   // Two upstream requests at a time, within the existing per-account refresh limit.
   for(let offset=0;offset<pending.length&&!controller.signal.aborted;offset+=2){
    await Promise.all(pending.slice(offset,offset+2).map(async([id,url])=>{
     try{
      const feed=await libraryApi.rss(url,controller.signal);
      const states=await libraryApi.rssMarks(id,feed.items.map(item=>item.id),controller.signal);
      if(controller.signal.aborted)return;
      const entry={feed,marks:states.items};
      fetched.current={...fetched.current,[id]:entry};setFeeds(fetched.current);
     }catch(error){if(!controller.signal.aborted)failures[id]={url,message:rssError(error)};}
     finally{if(!controller.signal.aborted)attempted.current.add(id);}
    }));
   }
   if(controller.signal.aborted)return;
   lastRefresh.current=refresh;setFetching(false);
   setFeedFailures(previous=>{
    const next={...previous};
    for(const [id] of pending)delete next[id];
    return {...next,...failures};
   });
  })();
  return()=>controller.abort();
 },[targetIds,filter,refresh]);

 function pick(next:Scope,nextFilter:Filter='all'){
  openedRequest.current?.abort();
  setSourcesOpen(false);
  setScope(next);setFilter(nextFilter);setCount(batchSize);setQuery('');setStarPage(1);setSelected(null);setNarrowReader(false);setMarkError('');
 }
 function reload(){if(filter==='starred')setStarRevision(value=>value+1);else{setCount(batchSize);setRefresh(value=>value+1);}}
 function rangeSaved(){
  fetched.current={};
  attempted.current.clear();
  setFeeds({});
  setFeedFailures({});
  setCount(batchSize);
  setRefresh(value=>value+1);
 }
 function updateSources(){setRevision(value=>value+1);onChanged();}
 function importedSources(){setSourcePage(1);updateSources();}
 function removedSources(ids:string[],group:string|null){
  const removed=new Set(ids);
  if(items.some(item=>removed.has(item.id))){feedRequest.current?.abort();setFetching(false);}
  openedRequest.current?.abort();
  setSources(old=>old&&({...old,items:old.items.filter(item=>!removed.has(item.id))}));
  const feeds={...fetched.current};
  for(const id of removed){delete feeds[id];attempted.current.delete(id);}
  fetched.current=feeds;setFeeds(feeds);
  if(scope&&('source' in scope?removed.has(scope.source):group===scope.group))pick(null);
  if(selected&&removed.has(selected.sourceId)){setSelected(null);setNarrowReader(false);}
  setStars(null);setStarRevision(value=>value+1);
  updateSources();
 }
 function markOf(entry:Entry){
  return marks[entryKey(entry.sourceId,entry.article.id)]||stars?.items.find(item=>item.sourceId===entry.sourceId&&item.article.id===entry.article.id)?.mark||feeds[entry.sourceId]?.marks.find(mark=>mark.id===entry.article.id)||emptyMark;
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
  openedRequest.current?.abort();setSelected(entry);setNarrowReader(true);if(!entry.archived)void changeMark(entry,{opened:true});
  if(filter!=='starred'||entry.article.content)return;
  const controller=new AbortController();openedRequest.current=controller;
  void libraryApi.rssArticle(entry.sourceId,entry.article.id,controller.signal).then(saved=>{
   if(!controller.signal.aborted)setSelected(saved);
  }).catch(()=>{/* The cached summary remains readable. */});
 }
 function backToArticles(){
  setNarrowReader(false);
  requestAnimationFrame(()=>{
   window.scrollTo(0,listScroll.current);
   if(previewOpener.current?.isConnected)previewOpener.current.focus({preventScroll:true});
   else document.getElementById('rss-article-search')?.focus({preventScroll:true});
  });
 }
 function subscribed(item:LibraryContentItem,feed:RssFeed){
  fetched.current={...fetched.current,[item.id]:{feed,marks:[]}};setFeeds(fetched.current);
  setSources(old=>old?{...old,items:[item,...old.items.filter(source=>source.id!==item.id)]}:{items:[item],total:1,page:1,pages:1});
  setSourcePage(1);setDialog(null);pick({source:item.id});updateSources();
  void libraryApi.rssMarks(item.id,feed.items.map(article=>article.id)).then(states=>{
   if(!live.current||fetched.current[item.id]?.feed!==feed)return;
   fetched.current={...fetched.current,[item.id]:{feed,marks:states.items}};setFeeds(fetched.current);
  }).catch(()=>{if(live.current)setMarkError('文章状态暂未载入，可刷新后重试。');});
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
 const loaded=targets.filter(item=>feeds[item.id]);
 const entries:Entry[]=filter==='starred'?(stars?.items||[]):loaded.flatMap(item=>(feeds[item.id]?.feed.items||[]).map(article=>({sourceId:item.id,sourceTitle:item.title,article})));
 const search=query.trim().toLocaleLowerCase();
 const visible=entries.filter(entry=>{
  const mark=markOf(entry);
  if(filter==='unread'&&mark.readAt)return false;
  if(filter==='starred'&&marks[entryKey(entry.sourceId,entry.article.id)]?.starred===false)return false;
  return filter==='starred'||!search||[entry.article.title,entry.sourceTitle,entry.article.summary].some(text=>text.toLocaleLowerCase().includes(search));
 });
 if(filter!=='starred')visible.sort((a,b)=>(b.article.publishedAt||'').localeCompare(a.article.publishedAt||''));
 const title=filter==='starred'?'收藏':scope&&'source'in scope?scoped[0]?.title||'订阅源':scope&&'group'in scope?scope.group||'未分组':filter==='unread'?'未读文章':'全部文章';
 const selectedMark=selected?markOf(selected):null;
 const selectedKey=selected?entryKey(selected.sourceId,selected.article.id):'';
 const markBusy=pendingMarks.has(selectedKey);
 const unloaded=active.some(item=>!feeds[item.id]);
 const failures=filter==='starred'?[]:targets.flatMap(source=>{
  const failure=feedFailures[source.id];
  return failure&&failure.url===source.sourceUrl?[{id:source.id,title:source.title,message:failure.message}]:[];
 });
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
  {sources?.total===0?<div className={styles.empty}><p>还没有 RSS 订阅。</p><button className="quiet-link" onClick={()=>setDialog('add')}>试用 OpenAI 官方 RSS →</button></div>:null}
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
    {sources&&sources.pages>1&&<nav className="shelf-pagination" aria-label="订阅源分页">
     <button disabled={sourcePage<=1} onClick={()=>{pick(null);setSourcePage(value=>value-1);}}>上一页</button>
     <span>{sources.page} / {sources.pages}</span><button disabled={sourcePage>=sources.pages} onClick={()=>{pick(null);setSourcePage(value=>value+1);}}>下一页</button>
    </nav>}
   </aside>
   <section className={styles.articlePane} aria-label="订阅文章">
    <header className={styles.streamHeading}><h2>{title}</h2>
     <button className={styles.iconButton} type="button" aria-label="刷新文章" disabled={fetching||filter!=='starred'&&!active.length} onClick={reload}><RefreshCw size={17}/></button>
    </header>
    <input id="rss-article-search" className={styles.search} type="search" aria-label="搜索文章" placeholder={filter==='starred'?'搜索全部收藏':'搜索文章'} maxLength={120} value={query} onChange={event=>{setQuery(event.target.value);setStarPage(1);}}/>
    {fetching&&<p role="status" className={styles.meta}>正在更新订阅…</p>}
    {filter==='starred'&&starError&&<p className={styles.feedWarning} role="alert">{starError}</p>}
    {failures.length===1&&<p className={styles.feedWarning} role="alert"><strong>{failures[0].title}</strong> · {failures[0].message}</p>}
    {failures.length>1&&<details className={styles.feedWarning}>
     <summary>{failures.length} 个订阅源未能更新</summary>
     <ul>{failures.map(failure=><li key={failure.id}><strong>{failure.title}</strong> · {failure.message}</li>)}</ul>
    </details>}
    {!fetching&&!hasFeedError&&scoped.length===1&&scoped[0].status==='paused'&&<p>订阅已暂停，可在订阅源管理恢复。</p>}
    {!fetching&&!hasFeedError&&!visible.length&&(filter==='starred'?Boolean(stars):Boolean(loaded.length))&&<p className={styles.meta}>{search?'没有匹配的文章。':filter==='starred'?'还没有收藏文章。':filter==='unread'?'当前文章已读完。':'订阅源暂时没有文章。'}</p>}
    <ul className={styles.articles}>{visible.map((entry,index)=>{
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
    {filter!=='starred'&&unloaded&&!fetching&&count<active.length&&<button className="button secondary" onClick={()=>setCount(value=>value+batchSize)}>载入更多订阅源</button>}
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
  {dialog==='opml'&&<RssOpmlDialog onClose={()=>setDialog(null)} onImported={importedSources}/>}
  {dialog==='manage'&&<SourceManager onClose={()=>setDialog(null)} onChanged={sourceChanged} onRangeSaved={rangeSaved} onRemoved={removedSources}/>}
 </section>;
}

function SourceAvatar({feed}:{feed?:RssFeed}){
 const [failed,setFailed]=useState('');
 const icon=feed?rssImageUrl(feed.iconUrl||'/favicon.ico',feed.siteUrl||feed.url):undefined;
 return icon&&icon!==failed?<img key={icon} className={styles.avatar} src={icon} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(icon)}/>:<Rss size={16} aria-hidden="true"/>;
}

function AddSubscription({groups,onClose,onSaved}:{groups:string[];onClose:()=>void;onSaved:(item:LibraryContentItem,feed:RssFeed)=>void}){
 const [url,setUrl]=useState(OPENAI_RSS),[name,setName]=useState(''),[group,setGroup]=useState(''),[feed,setFeed]=useState<RssFeed|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const controller=useRef<AbortController|null>(null),requestId=useRef('');
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function preview(){
  const request=new AbortController();controller.current=request;
  setFeed(null);setError('');setBusy(true);
  try{const result=await libraryApi.rss(url,request.signal);if(!request.signal.aborted){requestId.current=crypto.randomUUID();setFeed(result);setName(result.title);}}
  catch(error){if(!request.signal.aborted)setError(rssError(error));}finally{if(!request.signal.aborted)setBusy(false);}
 }
 async function save(){
  if(!feed||busy)return;setBusy(true);setError('');
  try{const item=await libraryApi.createContent({kind:'newsletter',title:name.trim()||feed.title,sourceUrl:feed.url,description:feed.description||null,category:group.trim()||null,status:'following'},requestId.current);onSaved(item,feed);}
  catch{setError('订阅保存失败，请重试。');}finally{setBusy(false);}
 }
 return <Dialog label="添加 RSS 订阅" header={<h2>添加 RSS 订阅</h2>} onClose={()=>{if(!busy)onClose();}} closeDisabled={busy}
  footer={<><button className="button secondary" disabled={busy} onClick={onClose}>取消</button>{feed&&<button className="button primary" disabled={busy} onClick={()=>void save()}>确认订阅</button>}</>}>
  <form onSubmit={event=>{event.preventDefault();void preview();}}>
   <label className="field">RSS 地址<input type="url" required maxLength={2000} disabled={busy} value={url} onChange={event=>{setUrl(event.target.value);setFeed(null);setError('');}}/></label>
   <label className="field">分组<input list="rss-groups" maxLength={80} disabled={busy} value={group} onChange={event=>{setGroup(event.target.value);requestId.current=crypto.randomUUID();}} placeholder="未分组"/></label>
   <datalist id="rss-groups">{groups.map(value=><option key={value} value={value}/>)}</datalist>
   <button className="button secondary" disabled={busy}>{busy?'处理中…':'预览订阅'}</button>
  </form>
  {error&&<p role="alert">{error}</p>}
  {feed&&<div className={styles.addPreview}><h3>{feed.title}</h3><label className="field">订阅名称<input value={name} maxLength={300} disabled={busy} onChange={event=>{setName(event.target.value);requestId.current=crypto.randomUUID();}}/></label><p className={styles.meta}>找到 {feed.items.length} 篇文章</p><ul>{feed.items.slice(0,3).map(article=><li key={article.id}>{article.title}</li>)}</ul></div>}
 </Dialog>;
}

function SourceManager({onClose,onChanged,onRangeSaved,onRemoved}:{onClose:()=>void;onChanged:(item:LibraryContentItem,removed:boolean)=>void;onRangeSaved:()=>void;onRemoved:(ids:string[],group:string|null)=>void}){
 const [editing,setEditing]=useState<LibraryContentItem|null>(null),[name,setName]=useState(''),[group,setGroup]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [sources,setSources]=useState<SubscriptionPage|null>(null),[groups,setGroups]=useState<{name:string;count:number}[]>([]);
 const [page,setPage]=useState(1),[category,setCategory]=useState(''),[search,setSearch]=useState(''),[listRevision,setListRevision]=useState(0);
 const [selecting,setSelecting]=useState(false),[checked,setChecked]=useState<string[]>([]),[all,setAll]=useState(false);
 const [deletion,setDeletion]=useState<{selection:RssDeleteSelection;preview:RssDeletePreview;requestId:string}|null>(null);
 const [keep,setKeep]=useState<boolean|null>(null),[notice,setNotice]=useState('');
 const selectButton=useRef<HTMLButtonElement>(null),deleteOpener=useRef<HTMLElement|null>(null);
 const [loading,setLoading]=useState(true),[listError,setListError]=useState(''),[groupError,setGroupError]=useState('');
 const [savedDays,setSavedDays]=useState<number|null>(null),[days,setDays]=useState(''),[rangeError,setRangeError]=useState(''),[rangeRequest,setRangeRequest]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setGroupError('');
  void libraryApi.rssGroups(controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   setGroups(result);
   setCategory(previous=>previous&&result.some(item=>item.name===previous)?previous:'');
  }).catch(()=>{if(!controller.signal.aborted)setGroupError('分类加载失败。');});
  return()=>controller.abort();
 },[listRevision]);
 useEffect(()=>{
  let active=true;
  setLoading(true);setListError('');
  const timer=setTimeout(()=>void libraryApi.content('newsletter',page,search,category,8).then(result=>{
   if(active){setSources(result);if(page!==result.page)setPage(result.page);}
  }).catch(()=>{if(active)setListError('订阅源加载失败。');}).finally(()=>{if(active)setLoading(false);}),search?160:0);
  return()=>{active=false;clearTimeout(timer);};
 },[page,search,category,listRevision]);
 useEffect(()=>{
  const controller=new AbortController();
  void libraryApi.rssSettings(controller.signal).then(({days})=>{
   if(!controller.signal.aborted){setSavedDays(days);setDays(String(days));}
  }).catch(()=>{if(!controller.signal.aborted)setRangeError('更新范围读取失败。');});
  return()=>controller.abort();
 },[rangeRequest]);
 async function saveRange(){
  const value=Number(days);
  if(busy||savedDays===null||!Number.isSafeInteger(value)||value<1||value===savedDays)return;
  setBusy(true);setRangeError('');
  try{
   const {days:updated}=await libraryApi.saveRssSettings(value);
   setSavedDays(updated);setDays(String(updated));onRangeSaved();
  }catch{setRangeError('更新范围保存失败，请重试。');}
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
   setDeletion({selection,preview:result,requestId:crypto.randomUUID()});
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
   if(group)setCategory('');
   setPage(1);setEditing(null);clearSelection();setSelecting(false);
   closePreview(false);setListRevision(value=>value+1);onRemoved(result.removedIds,group);
   setNotice(`已删除 ${result.sources} 个订阅，保留 ${result.kept} 篇收藏。`);
  }catch(cause){
   if(String(cause).includes('RSS_DELETE_CHANGED')){
    await preview(selection,false);
    setError('删除范围已变化，请核对新的数量后再次确认。');
   }else setError('暂时无法确认删除结果，请重试。');
  }finally{setBusy(false);}
 }
 if(deletion){
  const {selection,preview:current}=deletion;
  const title='group' in selection?`删除整个分类「${selection.group}」`:'删除订阅';
  return <Dialog label={title} header={<h2>{title}</h2>} closeDisabled={busy} onClose={()=>{if(!busy)closePreview();}}
   footer={<><button type="button" autoFocus className="button secondary" disabled={busy} onClick={()=>closePreview()}>取消</button>
    <button type="button" className="button primary" disabled={busy||(current.starred>0&&keep===null)} onClick={()=>void confirmDeletion()}>确认删除</button></>}>
   <p>涉及 {current.sources} 个订阅、{current.history} 篇已保存文章，其中 {current.starred} 篇已收藏。</p>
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
   <label>订阅更新范围（天）<input className={styles.search} type="number" inputMode="numeric" required min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={days} disabled={busy||savedDays===null} onChange={event=>setDays(event.target.value)}/></label>
   <button className="button secondary" disabled={busy||savedDays===null||!Number.isSafeInteger(Number(days))||Number(days)<1||Number(days)===savedDays}>保存范围</button>
   <p className={styles.meta}>按发布时间查询最近几天的文章，适用于全部订阅源。</p>
   {rangeError&&<p role="alert">{rangeError}{savedDays===null&&<> <button type="button" onClick={()=>{setRangeError('');setRangeRequest(value=>value+1);}}>重试</button></>}</p>}
  </form>
  <RssFeishuSettings/>
  <div className={styles.manageFilters}>
   <input type="search" aria-label="搜索订阅源" className={styles.search} placeholder="搜索订阅源" maxLength={120} value={search} disabled={busy} onChange={event=>{
    setSearch(event.target.value);setEditing(null);setPage(1);clearSelection();
   }}/>
   {groups.length>0&&<label className={styles.feishuField}><select aria-label="管理分类" value={category} disabled={busy} onChange={event=>{
    setCategory(event.target.value);setEditing(null);setPage(1);clearSelection();
   }}>
    <option value="">全部分类</option>
    {groups.map(item=><option value={item.name} key={item.name}>{item.name}（{item.count}）</option>)}
   </select></label>}
   <button ref={selectButton} type="button" className="button secondary" disabled={busy} aria-pressed={selecting} onClick={()=>{setSelecting(!selecting);setEditing(null);clearSelection();}}>{selecting?'结束选择':'选择订阅'}</button>
   {category&&<button className="button secondary" type="button" disabled={busy} onClick={()=>void preview({group:category})}>删除整个分类</button>}
  </div>
  {notice&&<p role="status">{notice}</p>}
  {selecting&&<div className={styles.actions} role="group" aria-label="删除所选订阅">
   <label><input type="checkbox" checked={all} disabled={busy||loading||!sources?.total} onChange={event=>{setAll(event.target.checked);setChecked([]);}}/>选中全部筛选结果（{sources?.total??0}）</label>
   <span role="status">已选 {all?sources?.total:checked.length} 个</span>
   <button className="button secondary" type="button" disabled={busy||loading||(!all&&!checked.length)}
    onClick={()=>void preview(all?{filter:{category,query:search.trim()}}:{ids:checked})}>删除所选</button>
  </div>}
  {(listError||groupError)&&<p role="alert">{listError||groupError} <button onClick={()=>setListRevision(value=>value+1)}>重试</button></p>}
  {loading&&<p role="status">正在读取订阅源…</p>}
  {!loading&&!listError&&sources?.total===0&&<p>{search||category?'没有匹配的订阅源。':'还没有订阅源。'}</p>}
  {error&&<p role="alert">{error}</p>}
  {!loading&&!listError&&sources?.items.map(item=><article key={item.id} className={styles.manageRow}>
   <div className={styles.manageIdentity}>
    {selecting?<label><input type="checkbox" checked={all||checked.includes(item.id)} disabled={busy||all} onChange={event=>setChecked(previous=>event.target.checked?[...previous,item.id]:previous.filter(id=>id!==item.id))}/> {item.title}</label>:<strong>{item.title}</strong>}
    <p className={styles.meta}>{item.category||'未分组'} · {item.status==='paused'?'已暂停':'订阅中'}</p>
   </div>
   {editing?.id===item.id?<form onSubmit={event=>{event.preventDefault();void update(item,'group');}}>
    <label className="field">订阅名称<input value={name} maxLength={300} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
    <label className="field">分组<input value={group} maxLength={80} disabled={busy} onChange={event=>setGroup(event.target.value)} placeholder="留空为未分组"/></label>
    <div className={styles.actions}><button className="button primary" disabled={busy}>保存订阅源</button><button type="button" disabled={busy} onClick={()=>setEditing(null)}>取消</button></div>
   </form>:!selecting&&<div className={`${styles.actions} ${styles.manageActions}`}><OverflowMenu label={`${item.title}的操作`} items={[
    {label:'编辑名称和分组',disabled:busy,action:()=>{setName(item.title);setGroup(item.category||'');setEditing(item);}},
    {label:item.status==='paused'?'恢复':'暂停',disabled:busy,action:()=>void update(item,'toggle')},
    {label:'取消订阅',disabled:busy,danger:true,action:()=>void preview({ids:[item.id]})}
   ]}/></div>}
  </article>)}
  {!loading&&!listError&&sources&&sources.pages>1&&<nav className="shelf-pagination" aria-label="管理订阅源分页">
   <button disabled={busy||sources.page===1} onClick={()=>{setEditing(null);setPage(sources.page-1);}}>上一页</button>
   <span>{sources.page} / {sources.pages}</span>
   <button disabled={busy||sources.page===sources.pages} onClick={()=>{setEditing(null);setPage(sources.page+1);}}>下一页</button>
  </nav>}
 </Dialog>;
}
