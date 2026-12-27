'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {useRouter} from 'next/navigation';
import {useEffect,useRef,useState} from 'react';
import {ListChecks,Search,X,Grid2X2,LibraryBig} from 'lucide-react';
import {initialize,configured,resetIdentity} from '@/lib/api';
import {getSession,subscribeIdentity} from '@/lib/auth-client';
import {shelfApi,shelfError} from '@/lib/bookshelf/api';
import {exportShelfCsv} from '@/lib/bookshelf/files';
import type {ShelfItem,ShelfPage,ShelfQuery} from '@/lib/bookshelf/types';
import type {Bootstrap} from '@/lib/types';
import AccountDialog from '../account/AccountDialog';
import Dialog from '../shared/Dialog';
import BookOrganizer from './BookOrganizer';
import BookCard,{Cover} from './BookCard';
import BookSpines from './BookSpines';
import BookDetail from './BookDetail';
import ImportDialog from './ImportDialog';
import WereadSyncDialog from './WereadSyncDialog';
import ApplicationNav from '../shared/ApplicationNav';
import OverflowMenu from '../shared/OverflowMenu';
import RecentReading from '../reader/RecentReading';
import {LibraryAppearance,LibraryFooter} from '../library/LibraryChrome';
import LibraryShowcase from '../library/LibraryShowcase';
import LibraryInsights from '../library/LibraryInsights';
import ArticleManagement from '../library/ArticleManagement';
import RssSubscriptions from '../library/RssSubscriptions';
import '../library/details.css';
import {libraryApi} from '@/lib/library/api';
const SeriesPage=dynamic(()=>import('@/components/series/SeriesPage'),{ssr:false,loading:()=><p role="status">正在载入专栏…</p>});
import {readShelfQuery,writeShelfQuery} from '@/lib/library/query-state';
const initial:ShelfQuery={query:'',status:'all',sort:'added',page:1};
export default function BookshelfApp(){
 const router=useRouter();
 const [identity,setIdentity]=useState<Bootstrap|null>(null),[data,setData]=useState<ShelfPage|null>(null),[query,setQuery]=useState(initial),[search,setSearch]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<ShelfItem|null>(null),[modal,setModal]=useState<'import'|'auth'|'sync'|null>(null),[undo,setUndo]=useState<ShelfItem|null>(null);
 const [shelfView,setShelfView]=useState<'covers'|'spines'|'list'>('covers');
 const [manageTab,setManageTab]=useState('books');
 const [experience,setExperience]=useState<'manage'|'showcase'>('manage');
 const [visitedArticles,setVisitedArticles]=useState(false);
 const articleScroll=useRef<number|null>(null);
 useEffect(()=>{
  function restore(){
   const params=new URLSearchParams(location.search),tab=params.get('manageTab'),view=params.get('view');
   setManageTab(tab==='series'||tab==='articles'||tab==='newsletters'||tab==='insights'?tab:'books');
   if(tab==='articles')setVisitedArticles(true);
   setExperience(params.get('experience')==='showcase'?'showcase':'manage');
   setShelfView(view==='spines'||view==='list'?view:'covers');
   const restored=readShelfQuery(params);setQuery(restored);setSearch(restored.query);
  }
  restore();window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[]);
 useEffect(()=>{
  if(manageTab!=='articles'||articleScroll.current===null)return;
  const frame=requestAnimationFrame(()=>window.scrollTo(0,articleScroll.current||0));
  return ()=>cancelAnimationFrame(frame);
 },[manageTab]);
 function selectTab(next:string,href?:string){
  if(next===manageTab&&!href)return;
  if(manageTab==='articles')articleScroll.current=window.scrollY;
  const url=new URL(href||location.href,location.origin);
  url.searchParams.set('manageTab',next);
  history.pushState(null,'',url);
  if(next==='articles')setVisitedArticles(true);
  setManageTab(next);
 }
 function changeExperience(next:'manage'|'showcase'){
  if(next==='showcase'&&!registered){setModal('auth');return;}
  setExperience(next);
  const url=new URL(location.href);url.searchParams.set('experience',next);
  history.pushState(null,'',url);
 }
 function changeView(next:'covers'|'spines'|'list'){setShelfView(next);const url=new URL(location.href);url.searchParams.set('view',next);history.replaceState(null,'',url);}
 const [registered,setRegistered]=useState(false),[fileRevision,setFileRevision]=useState(0);
 const [removed,setRemoved]=useState(false),[readingActive,setReadingActive]=useState(false),[opening,setOpening]=useState(false);
 const [organizing,setOrganizing]=useState<ShelfItem[]|null>(null);
 const [bulkMode,setBulkMode]=useState(false),[checked,setChecked]=useState<Set<string>>(new Set()),[bulkConfirm,setBulkConfirm]=useState(false),[notice,setNotice]=useState(''),[deleteTargets,setDeleteTargets]=useState<ShelfItem[]>([]);
 const initialUrl=useRef(true);
 const epoch=useRef(0),ticket=useRef(0),detailTicket=useRef(0),owner=useRef<string|null>(null);
 useEffect(()=>{let live=true,timer:ReturnType<typeof setTimeout>|null=null;
  async function sync(){const n=++epoch.current;ticket.current++;setOpening(false);setIdentity(null);setData(null);setSelected(null);setUndo(null);setModal(null);setRemoved(false);setReadingActive(false);setQuery(initial);setSearch('');setError('');setBulkMode(false);setOrganizing(null);setChecked(new Set());setBulkConfirm(false);setDeleteTargets([]);setNotice('');setBusy(false);if(!configured()){setError('阅读服务尚未连接。');return;}
   try{const b=await initialize();if(!live||n!==epoch.current)return;const current=await getSession();if(!live||n!==epoch.current||current?.user.id!==b.profile.id)return;const context=await shelfApi.readingContext();if(!live||n!==epoch.current)return;owner.current=b.profile.id;setRegistered(Boolean(current&&!current.user.isAnonymous));setReadingActive(Boolean(context));if(initialUrl.current){const q=readShelfQuery(new URLSearchParams(location.search));setQuery(q);setSearch(q.query);initialUrl.current=false;}setIdentity(b);}catch(e){if(live&&n===epoch.current)setError(shelfError(e));}}
  void sync();const sub=configured()?subscribeIdentity(s=>{const next=s?.user.id||null;if(next===owner.current)return;owner.current=next;epoch.current++;ticket.current++;setIdentity(null);setReadingActive(false);setData(null);setSelected(null);setModal(null);setUndo(null);setBulkMode(false);setChecked(new Set());setBulkConfirm(false);setDeleteTargets([]);setNotice('');resetIdentity();if(timer)clearTimeout(timer);timer=setTimeout(()=>{if(live)void sync();},0);}):null;
  return()=>{live=false;epoch.current++;ticket.current++;sub?.();if(timer)clearTimeout(timer);};
 },[]);
 async function load(){if(!identity)return;setFileRevision(v=>v+1);const n=epoch.current,t=++ticket.current;setBusy(true);setError('');setChecked(new Set());setBulkConfirm(false);setDeleteTargets([]);try{const result=await (removed?shelfApi.removed(query.page):shelfApi.list(query));if(n===epoch.current&&t===ticket.current){setData(result);}}catch(e){if(n===epoch.current&&t===ticket.current)setError(shelfError(e));}finally{if(n===epoch.current&&t===ticket.current)setBusy(false);}}
 useEffect(()=>{void load();if(identity&&!removed)history.replaceState(null,'',writeShelfQuery(new URL(location.href),query));},[identity?.profile.id,query,removed]);
 useEffect(()=>{if(!identity)return;const id=new URLSearchParams(location.search).get('entry');if(!id)return;let live=true;const n=epoch.current,t=++detailTicket.current;void shelfApi.get(id).then(item=>{if(live&&n===epoch.current&&t===detailTicket.current)setSelected(item);}).catch(e=>{if(live&&n===epoch.current&&t===detailTicket.current)setError(shelfError(e));});return()=>{live=false;};},[identity?.profile.id]);
 async function openDetail(item:ShelfItem|string,isCurrent?:()=>boolean){
  const n=epoch.current,t=++detailTicket.current;
  const current=()=>n===epoch.current&&t===detailTicket.current;
  setOpening(!isCurrent);setError('');setSelected(null);
  // List snapshots may precede a committed sync. Detail must read the current owned entry.
  try{const book=await shelfApi.get(typeof item==='string'?item:item.id);if(current()&&(!isCurrent||isCurrent()))setSelected(book);}
  catch(e){if(current()){if(isCurrent)throw e;setError(shelfError(e));}}
  finally{if(current()&&!isCurrent)setOpening(false);}
 }
 function showModal(next:'import'|'auth'|'sync'){detailTicket.current++;setOpening(false);setSelected(null);setModal(next);}
 async function navigate(item:ShelfItem){const n=epoch.current;if(!item.bookId&&!confirm('将书名和作者登记到公共书目，再继续？你的来源信息、书架状态和私人笔记不会公开。'))return;await shelfApi.registerBook(item.id);if(n!==epoch.current)return;router.push(`/?shelf=${encodeURIComponent(item.id)}`);}
 async function directlyRead(item:ShelfItem){const n=epoch.current,book=await shelfApi.registerPrivateBook(item.id);if(n===epoch.current)router.push('/read?book='+encodeURIComponent(book.id));}
 async function exportBooks(){if(!identity||busy)return;const n=epoch.current;setBusy(true);try{let q={...initial},p=await shelfApi.list(q),items=[...p.items];for(let i=2;i<=p.pages;i++){if(n!==epoch.current)return;const next=await shelfApi.list({...q,page:i});items.push(...next.items);}if(n!==epoch.current)return;const overview=await libraryApi.overview();if(n!==epoch.current)return;const details=new Map(overview.books.map(book=>[book.id,book.details]));const url=URL.createObjectURL(new Blob([exportShelfCsv(items.map(item=>({...item,details:details.get(item.id)})))],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='我的书架.csv';a.click();URL.revokeObjectURL(url);}catch(e){if(n===epoch.current)setError(shelfError(e));}finally{if(n===epoch.current)setBusy(false);}}
 const counts=data?.counts||{all:0,want:0,reading:0,read:0};
 const checkedItems=data?.items.filter(item=>checked.has(item.id))||[];
 function check(id:string,value:boolean){setChecked(previous=>{const next=new Set(previous);if(value)next.add(id);else next.delete(id);return next;});}
 function requestDelete(items:ShelfItem[]){detailTicket.current++;setOpening(false);setSelected(null);setDeleteTargets(items);setError('');setBulkConfirm(true);}
 async function removeChecked(){if(busy||!identity||!deleteTargets.length)return;const n=epoch.current,ids=deleteTargets.map(item=>item.id);setBusy(true);setError('');try{const result=await shelfApi.deleteMany(ids);if(n!==epoch.current)return;setNotice(`已彻底删除 ${result.deleted} 本书及相关个人内容。`);setUndo(null);setBulkConfirm(false);setDeleteTargets([]);await load();}catch(e){if(n===epoch.current)setError(shelfError(e));}finally{if(n===epoch.current)setBusy(false);}}
 const shelfMain=<main id="epub-files" className="shelf-main"><div className="shelf-heading"><div><h1>我的书架</h1>{removed&&<p>已移除的书仍保留记录，可在详情中恢复。</p>}</div><div className="shelf-actions">{experience==='manage'&&<button className="button secondary" onClick={()=>changeExperience('showcase')}>{registered?'书库展示':'登录后管理公开书库'}</button>}<button className="button primary" disabled={!identity||busy} onClick={()=>showModal('import')}>添加 / 导入书籍</button><OverflowMenu label="书库更多操作" items={[{label:'同步微信读书',disabled:!identity||busy,action:()=>showModal('sync')},{label:'导出书目',disabled:!identity||busy||!counts.all,action:()=>void exportBooks()},...(registered&&!removed?[{label:'整理资料',disabled:busy,action:()=>setOrganizing([])}]:[]),{label:bulkMode?'完成批量管理':'批量管理',disabled:!identity||busy,action:()=>{setShelfView('covers');setBulkMode(v=>!v);if(bulkMode&&query.missing)setQuery({...query,missing:'',page:1});setChecked(new Set());setBulkConfirm(false);setDeleteTargets([]);}},{label:removed?'返回书架':'已移除的书',disabled:!identity||busy,action:()=>{setRemoved(v=>!v);setQuery(initial);setSearch('');}}]}/></div></div>
 <div className="library-main-search"><form onSubmit={e=>{e.preventDefault();setQuery({...query,query:search,page:1});}}><Search size={19} aria-hidden="true"/><input aria-label="搜索书架" disabled={!identity||removed} maxLength={120} value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索书名、作者、ISBN"/>{search&&<button type="button" aria-label="清空搜索" disabled={busy} onClick={()=>{setSearch('');setQuery({...query,query:'',page:1});}}><X size={18}/></button>}<button className="button secondary" type="submit" disabled={!identity||removed}>搜索</button></form></div>
 {registered&&identity&&!removed&&<RecentReading shelfPreview covers={data?.items} userId={identity.profile.id} revision={fileRevision} onContinue={(item,chooseVersions)=>router.push(`/read?book=${item.scope.bookId}&version=${item.scope.hash}${chooseVersions?'&versions=1':item.uploadId?'&upload='+item.uploadId:''}`)}/>}
 <div className="shelf-tools"><div className="shelf-filter-controls"><div className="shelf-tabs" role="group" aria-label="阅读状态筛选">{Object.entries({all:'全部',want:'想读',reading:'在读',read:'已读'}).map(([v,l])=><button key={v} aria-pressed={query.status===v} disabled={!identity||busy||removed} onClick={()=>setQuery({...query,status:v as ShelfQuery['status'],page:1})}>{l} <small>{counts[v as keyof typeof counts]}</small></button>)}</div><div className="shelf-search-tools"><div className="library-view-toggle" role="group" aria-label="书架视图"><button type="button" aria-label="封面视图" aria-pressed={shelfView==='covers'} onClick={()=>changeView('covers')}><Grid2X2 size={19}/></button><button type="button" aria-label="书脊视图" aria-pressed={shelfView==='spines'} disabled={bulkMode} onClick={()=>changeView('spines')}><LibraryBig size={19}/></button><button type="button" aria-label="列表视图" disabled={bulkMode} aria-pressed={shelfView==='list'} onClick={()=>changeView('list')}><ListChecks size={19}/></button></div><select aria-label="书架排序" value={query.sort} disabled={!identity||busy||removed} onChange={e=>setQuery({...query,sort:e.target.value as ShelfQuery['sort'],page:1})}><option value="added">最近加入</option><option value="readAt">最近阅读</option><option value="title">书名</option><option value="author">作者</option></select></div></div></div>
 {bulkMode&&<div className="shelf-bulk-tools" role="group" aria-label="批量选择操作">{registered&&!removed&&<label>资料筛选 <select value={query.missing||''} disabled={busy}
 onChange={event=>setQuery({...query,missing:event.target.value as ShelfQuery['missing'],page:1})}><option value="">全部资料</option><option value="intro">缺简介</option><option value="tags">缺标签</option></select></label>}<label><input type="checkbox" aria-label="全选当前页" disabled={busy||!data?.items.length} checked={Boolean(data?.items.length&&checkedItems.length===data.items.length)} onChange={e=>setChecked(new Set(e.target.checked?data?.items.map(i=>i.id):[]))}/>全选当前页</label><span role="status">已选择 {checkedItems.length} 本</span>{registered&&!removed&&<button className="button secondary" disabled={busy||!checkedItems.length} onClick={()=>setOrganizing(checkedItems)}>整理资料</button>}<button className="shelf-remove-selected" disabled={busy||!checkedItems.length} onClick={()=>requestDelete(checkedItems)}>删除所选</button></div>}
 {error&&<div role="alert" className="inline-error">{error} <button onClick={()=>void load()}>重新载入</button></div>}{undo&&<p role="status">已从书架移除《{undo.title}》，记录仍保留。<button disabled={busy} onClick={()=>{const n=epoch.current;void shelfApi.restore(undo.id).then(()=>{if(n===epoch.current){setUndo(null);void load();}}).catch(e=>{if(n===epoch.current)setError(shelfError(e));});}}>撤销移除</button></p>}
 {opening&&<p role="status">正在加载书籍详情…</p>}{busy&&<p role="status">正在整理书架…</p>}{data&&!data.items.length&&!busy&&<div className="shelf-empty"><span>✦</span><h2>{query.missing?'没有待补资料':counts.all||query.query||query.status!=='all'?'没有找到这些书':'书架还空着'}</h2>{query.query||query.status!=='all'||query.missing?<button className="quiet-link" onClick={()=>{setSearch('');setQuery({...query,query:'',status:'all',missing:'',page:1});}}>清除搜索和筛选</button>:!counts.all?<p>手动填入书名和作者，或导入你的书单。</p>:null}</div>}
 {notice&&<p className="shelf-bulk-notice" role="status">{notice}</p>}
 {shelfView==='list'?<div className="library-list">{data?.items.map((item,index)=><div className="library-list-entry" key={item.id}><button onClick={()=>void openDetail(item)}><Cover item={{...item,status:undefined}} size="M" eager={index<6}/><span><strong>{item.title}</strong><small>{item.author}</small></span><span className="library-list-status">{{want:'想读',reading:'在读',read:'已读'}[item.status]}</span></button></div>)}</div>:shelfView==='spines'&&data?<BookSpines items={data.items} onOpen={item=>void openDetail(item)}/>:<div className="shelf-grid" aria-busy={busy}>{data?.items.map((item,index)=><div key={item.id} className={`shelf-book-entry${checked.has(item.id)?' is-selected':''}`}><BookCard item={item} eager={index<6} onOpen={()=>void openDetail(item)}/>{bulkMode&&<label className="shelf-book-select"><input type="checkbox" aria-label={`选择《${item.title}》`} checked={checked.has(item.id)} disabled={busy} onChange={e=>check(item.id,e.target.checked)}/><span>选择</span></label>}</div>)}</div>}{data&&data.total>0&&<nav className="shelf-pagination" aria-label="书架分页"><button disabled={busy||data.page<=1} onClick={()=>setQuery({...query,page:data.page-1})}>上一页</button><span>第 {data.page} / {data.pages} 页 · 共 {data.total} 本</span><button disabled={busy||data.page>=data.pages} onClick={()=>setQuery({...query,page:data.page+1})}>下一页</button></nav>}
 </main>;
 return <div className="site shelf-site" data-mode="library" data-library-panel={experience==='manage'?manageTab:undefined}><header className="site-header"><Link className="brand" href="/"><span>朝生暮死<small>ZHAOSHENG MUSI</small></span></Link><div className="library-header-actions"><LibraryAppearance/><ApplicationNav active="library" onAccount={()=>showModal('auth')}/></div></header>{experience==='showcase'&&identity&&registered?<LibraryShowcase key={identity.profile.id} userId={identity.profile.id} revision={fileRevision} onManage={()=>changeExperience('manage')} onEditBook={id=>{changeExperience('manage');setManageTab('books');const url=new URL(location.href);url.searchParams.set('manageTab','books');history.replaceState(null,'',url);const n=epoch.current;void shelfApi.get(id).then(item=>{if(n===epoch.current)void openDetail(item);}).catch(e=>{if(n===epoch.current)setError(shelfError(e));});}}/>:<><nav className="library-private-tabs" aria-label="私人书库内容">{[['books','书架'],['series','专栏'],['articles','文章管理'],['newsletters','订阅管理'],['insights','阅读统计']].map(([id,label])=><button key={id} aria-current={manageTab===id?'page':undefined} onClick={()=>selectTab(id)}>{label}</button>)}</nav>
 {manageTab==='series'&&<SeriesPage embedded/>}{manageTab==='books'&&shelfMain}
 {identity&&visitedArticles&&<div hidden={manageTab!=='articles'}><main className="shelf-main"><ArticleManagement key={identity.profile.id}
  onChanged={()=>setFileRevision(v=>v+1)} onOpenRss={href=>selectTab('newsletters',href)} active={manageTab==='articles'}/></main></div>}
 {identity&&manageTab==='insights'&&<main className="shelf-main"><LibraryInsights key={identity.profile.id} userId={identity.profile.id} revision={fileRevision}
  onOpen={openDetail}/></main>}
 {identity&&manageTab==='newsletters'&&<main className="shelf-main">{registered?<RssSubscriptions key={identity.profile.id}
  onChanged={()=>setFileRevision(v=>v+1)} onManageArticles={()=>selectTab('articles','/bookshelf?manageTab=articles&articleView=rss')}/>
  :<section><h1>RSS 订阅</h1><p>登录后管理订阅源和阅读记录。</p><button className="button primary" onClick={()=>showModal('auth')}>登录</button></section>}</main>}
 </>}<LibraryFooter/>
 {identity&&selected&&<BookDetail key={identity.profile.id+selected.id} item={selected} userId={identity.profile.id} onClose={()=>setSelected(null)} onChanged={next=>{setFileRevision(v=>v+1);if(!next){setUndo(selected);setSelected(null);}else setSelected(next);void load();}} onDelete={()=>{const item=selected;setSelected(null);requestDelete([item]);}} registered={registered} onRead={()=>directlyRead(selected)} onStart={()=>navigate(selected)}/>}
 {identity&&organizing!==null&&<BookOrganizer key={identity.profile.id} items={organizing} onClose={()=>setOrganizing(null)} onChanged={()=>void load()}/>}
 {identity&&modal==='import'&&<ImportDialog key={identity.profile.id} userId={identity.profile.id} onClose={()=>setModal(null)} onImported={()=>{setFileRevision(v=>v+1);void load();}}/>}
 {identity&&modal==='sync'&&<WereadSyncDialog key={identity.profile.id} userId={identity.profile.id} onClose={()=>setModal(null)} onSynced={()=>void load()}/>} 
 {modal==='auth'&&<AccountDialog readingActive={readingActive} onClose={()=>setModal(null)} onChanged={()=>{resetIdentity();}}/>}
 {identity&&bulkConfirm&&<Dialog label="彻底删除书籍" onClose={()=>{if(!busy){setBulkConfirm(false);setDeleteTargets([]);}}}><h2>彻底删除所选的 {deleteTargets.length} 本书？</h2><p>将永久删除所选书架条目，以及你在这些书下的全部阅读记录、私人笔记、琥珀、阅读总结和感想，并扣除相关累计阅读时间。删除后无法恢复。</p><ul className="shelf-remove-list">{deleteTargets.map(item=><li key={item.id}>{item.title}<small> · {item.author}</small></li>)}</ul><div className="shelf-actions"><button className="button secondary" disabled={busy} onClick={()=>setBulkConfirm(false)}>取消</button><button className="button primary" disabled={busy||!deleteTargets.length} onClick={()=>void removeChecked()}>{busy?'正在删除…':`确认删除 ${deleteTargets.length} 本`}</button></div>{error&&<p className="inline-error" role="alert">{error}</p>}</Dialog>}
 </div>;
}
