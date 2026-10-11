'use client';
import {useEffect,useRef,useState} from 'react';
import {initialize,configured,resetIdentity} from '@/lib/api';
import {getSession,subscribeIdentity} from '@/lib/auth-client';
import {shelfApi,shelfError} from '@/lib/bookshelf/api';
import {exportShelfCsv} from '@/lib/bookshelf/files';
import type {ShelfItem,ShelfPage,ShelfQuery} from '@/lib/bookshelf/types';
import type {Bootstrap} from '@/lib/types';
import AccountDialog from '../AccountDialog';
import Dialog from './Dialog';
import BookCard from './BookCard';
import BookDetail from './BookDetail';
import ImportDialog from './ImportDialog';
const initial:ShelfQuery={query:'',status:'all',sort:'added',page:1};
export default function BookshelfApp(){
 const [identity,setIdentity]=useState<Bootstrap|null>(null),[data,setData]=useState<ShelfPage|null>(null),[query,setQuery]=useState(initial),[search,setSearch]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<ShelfItem|null>(null),[modal,setModal]=useState<'import'|'auth'|null>(null),[undo,setUndo]=useState<ShelfItem|null>(null);
 const [removed,setRemoved]=useState(false),[readingActive,setReadingActive]=useState(false);
 const epoch=useRef(0),ticket=useRef(0),owner=useRef<string|null>(null);
 useEffect(()=>{let live=true,timer:ReturnType<typeof setTimeout>|null=null;
  async function sync(){const n=++epoch.current;ticket.current++;setIdentity(null);setData(null);setSelected(null);setUndo(null);setModal(null);setRemoved(false);setReadingActive(false);setQuery(initial);setSearch('');setError('');if(!configured()){setError('阅读服务尚未连接。');return;}
   try{const b=await initialize();if(!live||n!==epoch.current)return;const current=await getSession();if(!live||n!==epoch.current||current?.user.id!==b.profile.id)return;const context=await shelfApi.readingContext();if(!live||n!==epoch.current)return;owner.current=b.profile.id;setReadingActive(Boolean(context));setIdentity(b);}catch(e){if(live&&n===epoch.current)setError(shelfError(e));}}
  void sync();const sub=configured()?subscribeIdentity(s=>{const next=s?.user.id||null;if(next===owner.current)return;owner.current=next;epoch.current++;ticket.current++;setIdentity(null);setReadingActive(false);setData(null);setSelected(null);setModal(null);setUndo(null);resetIdentity();if(timer)clearTimeout(timer);timer=setTimeout(()=>{if(live)void sync();},0);}):null;
  return()=>{live=false;epoch.current++;ticket.current++;sub?.();if(timer)clearTimeout(timer);};
 },[]);
 async function load(){if(!identity)return;const n=epoch.current,t=++ticket.current;setBusy(true);setError('');try{const result=await (removed?shelfApi.removed(query.page):shelfApi.list(query));if(n===epoch.current&&t===ticket.current)setData(result);}catch(e){if(n===epoch.current&&t===ticket.current)setError(shelfError(e));}finally{if(n===epoch.current&&t===ticket.current)setBusy(false);}}
 useEffect(()=>{void load();},[identity?.profile.id,query,removed]);
 async function navigate(item:ShelfItem,discussion:boolean){const n=epoch.current;if(!item.bookId&&!confirm('将书名和作者登记到公共书目，再继续？你的来源信息、书架状态和私人笔记不会公开。'))return;const book=await shelfApi.registerBook(item.id);if(n!==epoch.current)return;location.assign(discussion?`/discussion?book=${encodeURIComponent(book.id)}`:`/?shelf=${encodeURIComponent(item.id)}`);}
 async function exportBooks(){if(!identity||busy)return;const n=epoch.current;setBusy(true);try{let q={...initial},p=await shelfApi.list(q),items=[...p.items];for(let i=2;i<=p.pages;i++){if(n!==epoch.current)return;const next=await shelfApi.list({...q,page:i});items.push(...next.items);}if(n!==epoch.current)return;const url=URL.createObjectURL(new Blob([exportShelfCsv(items)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='我的书架.csv';a.click();URL.revokeObjectURL(url);}catch(e){if(n===epoch.current)setError(shelfError(e));}finally{if(n===epoch.current)setBusy(false);}}
 const counts=data?.counts||{all:0,want:0,reading:0,read:0};
 return <div className="site shelf-site"><header className="site-header"><a className="brand" href="/">纸间 <small>SHIJIAN</small></a><nav aria-label="主导航"><a href="/">共读书房</a><a href="/bookshelf" className="nav-active">我的书架</a><a href="/discussion">匿名讨论</a><button onClick={()=>setModal('auth')}>我的账户</button></nav></header><main className="shelf-main"><div className="shelf-heading"><div><div className="eyebrow">A LIFE BETWEEN PAGES</div><h1>我的书架</h1><p>{removed?'已移除的书仍保留记录，可在详情中恢复。':'把想读的、正读的和读过的书，放在一起。'}</p></div><div className="shelf-actions"><button className="button primary" disabled={!identity||busy} onClick={()=>setModal('import')}>添加 / 导入书籍</button><button className="button secondary" disabled={!identity||busy||!counts.all} onClick={()=>void exportBooks()}>导出书目</button></div></div>
 {data?.items.length? <div className="shelf-spines" aria-hidden="true">{data.items.slice(0,12).map((b,i)=><span key={b.id} style={{height:60+i%4*7}}>{b.title}</span>)}</div>:null}
 <div className="shelf-tools"><button className="text-button" disabled={!identity||busy} onClick={()=>{setRemoved(!removed);setQuery(initial);setSearch('');}}>{removed?'返回书架':'已移除的书'}</button><div className="shelf-tabs" role="group" aria-label="阅读状态筛选">{Object.entries({all:'全部',want:'想读',reading:'在读',read:'已读'}).map(([v,l])=><button key={v} aria-pressed={query.status===v} disabled={!identity||busy||removed} onClick={()=>setQuery({...query,status:v as ShelfQuery['status'],page:1})}>{l} <small>{counts[v as keyof typeof counts]}</small></button>)}</div><form onSubmit={e=>{e.preventDefault();setQuery({...query,query:search,page:1});}}><input aria-label="搜索书架" disabled={!identity||busy||removed} maxLength={120} value={search} onChange={e=>setSearch(e.target.value)} placeholder="书名或作者"/><button disabled={!identity||busy||removed}>搜索</button></form><select aria-label="书架排序" value={query.sort} disabled={!identity||busy||removed} onChange={e=>setQuery({...query,sort:e.target.value as ShelfQuery['sort'],page:1})}><option value="added">最近加入</option><option value="readAt">最近阅读</option><option value="title">书名</option><option value="author">作者</option></select></div>
 {error&&<div role="alert" className="inline-error">{error} <button onClick={()=>void load()}>重新载入</button></div>}{undo&&<p role="status">已从书架移除《{undo.title}》，记录仍保留。<button disabled={busy} onClick={()=>{const n=epoch.current;void shelfApi.restore(undo.id).then(()=>{if(n===epoch.current){setUndo(null);void load();}}).catch(e=>{if(n===epoch.current)setError(shelfError(e));});}}>撤销移除</button></p>}
 {busy&&<p role="status">正在整理书架…</p>}{data&&!data.items.length&&!busy&&<div className="shelf-empty"><span>✦</span><h2>{counts.all?'没有找到这些书':'书架还空着'}</h2><p>手动填入书名和作者，或导入你的书单。</p></div>}
 <div className="shelf-grid" aria-busy={busy}>{data?.items.map(item=><BookCard key={item.id} item={item} onOpen={()=>setSelected(item)}/>)}</div>{data&&data.total>0&&<nav className="shelf-pagination" aria-label="书架分页"><button disabled={busy||data.page<=1} onClick={()=>setQuery({...query,page:data.page-1})}>上一页</button><span>第 {data.page} / {data.pages} 页 · 共 {data.total} 本</span><button disabled={busy||data.page>=data.pages} onClick={()=>setQuery({...query,page:data.page+1})}>下一页</button></nav>}
 </main><footer className="site-footer">书架与一句话只属于你。外部阅读时长不计入本站琥珀。</footer>
 {identity&&selected&&<BookDetail key={identity.profile.id+selected.id} item={selected} userId={identity.profile.id} onClose={()=>setSelected(null)} onChanged={next=>{if(!next){setUndo(selected);setSelected(null);}else setSelected(next);void load();}} onStart={()=>navigate(selected,false)} onDiscuss={()=>navigate(selected,true)}/>}
 {identity&&modal==='import'&&<ImportDialog key={identity.profile.id} userId={identity.profile.id} onClose={()=>setModal(null)} onImported={()=>void load()}/>}
 {modal==='auth'&&<AccountDialog readingActive={readingActive} onClose={()=>setModal(null)} onChanged={()=>{resetIdentity();}}/>}
 </div>;
}
