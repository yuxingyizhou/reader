'use client';
import {useEffect,useRef,useState} from 'react';
import {Download,ImageOff,RefreshCw,Trash2} from 'lucide-react';
import {subscribeIdentityInvalidation} from '@/lib/auth-client';
import type {AdminCover,CoverPage,CoverStats} from '@/lib/bookshelf/cover-types';
import Dialog from './bookshelf/Dialog';
import {coverErrorText} from '@/lib/bookshelf/cover-errors';

const labels={queued:'等待保存',saving:'正在保存',ready:'已保存',failed:'保存失败',deleted:'已删除',missing:'未找到封面'};
async function coverRequest<T>(path:string,signal:AbortSignal,data?:unknown):Promise<T>{
 const response=await fetch(path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:data?JSON.stringify(data):undefined,signal:AbortSignal.any([signal,AbortSignal.timeout(75000)])});
 const value=await response.json() as T&{error?:{code?:string}};if(!response.ok)throw Error(value?.error?.code||'SERVICE_UNAVAILABLE');return value;
}
function CoverThumb({item}:{item:AdminCover}){const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[item.imageUrl]);return <div className="admin-cover-thumb">{item.imageUrl&&!failed?<img src={item.imageUrl} alt={`${item.title} 封面`} loading="lazy" onError={()=>setFailed(true)}/>:<ImageOff size={22} aria-hidden="true"/>}</div>;}
export default function AdminCovers(){
 const [query,setQuery]=useState(''),[page,setPage]=useState(1),[data,setData]=useState<CoverPage|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[removing,setRemoving]=useState<AdminCover|null>(null),[confirmation,setConfirmation]=useState('');
 const live=useRef(true),identity=useRef(0),action=useRef<AbortController|null>(null),reads=useRef<AbortController|null>(null);
 useEffect(()=>{live.current=true;const invalidate=()=>{identity.current++;action.current?.abort();reads.current?.abort();setData(null);setRemoving(null);setConfirmation('');setNotice('');setError('');setBusy(false);};const unsubscribe=subscribeIdentityInvalidation(invalidate);return()=>{live.current=false;identity.current++;action.current?.abort();reads.current?.abort();unsubscribe();};},[]);
 useEffect(()=>{
  const c=new AbortController(),generation=identity.current;reads.current?.abort();reads.current=c;setLoading(true);
  const timer=setTimeout(()=>{void coverRequest<CoverPage>(`/api/admin/covers?q=${encodeURIComponent(query)}&page=${page}`,c.signal).then(value=>{if(live.current&&!c.signal.aborted&&generation===identity.current){setData(value);setPage(value.page);}}).catch(()=>{if(!c.signal.aborted&&generation===identity.current)setError('封面列表未能加载，请重试。');}).finally(()=>{if(live.current&&!c.signal.aborted&&generation===identity.current)setLoading(false);});},200);
  return()=>{clearTimeout(timer);c.abort();};
 },[query,page,revision]);
 // Keep progress visible if a task was started on another page/device.
 useEffect(()=>{if(busy||!data||(data.stats.queued+data.stats.saving===0))return;const timer=setInterval(()=>setRevision(v=>v+1),5000);return()=>clearInterval(timer);},[busy,data?.stats.queued,data?.stats.saving]);
 async function mutate(kind:'queue'|'delete'|'retry',item?:AdminCover){
  if(busy)return;const c=new AbortController(),generation=identity.current;action.current=c;setBusy(true);setError('');setNotice('');
  const active=()=>live.current&&!c.signal.aborted&&identity.current===generation;
  try{
   const path=item?`/api/admin/covers/${encodeURIComponent(item.id)}`:'/api/admin/covers';
   let result=await coverRequest<{stats:CoverStats}>(path,c.signal,{action:kind,...(kind==='delete'?{confirmation}:{} )});
   if(!active())return;
   if(kind==='delete'){setRemoving(null);setConfirmation('');setNotice(`已删除《${item!.title}》的封面，书籍与阅读内容保留。`);}
   else{
    while(active()&&(result.stats.queued>0||result.stats.saving>0)){
     setData(old=>old?{...old,stats:result.stats}:old);
     if(result.stats.queued===0){await new Promise<void>(resolve=>{const t=setTimeout(resolve,1000);c.signal.addEventListener('abort',()=>{clearTimeout(t);resolve();},{once:true});});if(!active())return;}
     result=await coverRequest('/api/admin/covers',c.signal,{action:'process'});
     if(active())setRevision(v=>v+1);
    }
    if(active())setNotice('本轮匹配已结束。未找到或保存失败的封面可以稍后重试。');
   }
   if(active())setRevision(v=>v+1);
  }catch(e){if(active())setError(String(e).includes('COVER_BUSY')?'这张封面正在处理，请稍后刷新。':kind==='delete'?'封面未能删除，请重试。':'处理暂时中断，已排队的任务会在后台继续；可刷新查看进度。');}
  finally{if(active()){setBusy(false);action.current=null;}}
 }
 return <section className="admin-covers" aria-label="封面管理">
  <header className="admin-section-heading"><div><h2>封面</h2><p className="small-copy">保存到本站，跨设备使用。</p></div><button className="button primary" disabled={busy||loading} onClick={()=>void mutate('queue')}><Download size={16} aria-hidden="true"/>{busy?'正在处理封面…':'一键匹配并下载封面'}</button></header>
  <p className="admin-cover-help small-copy">优先使用已有封面；缺少地址时按 ISBN 匹配。已保存和主动删除的封面会跳过。离开页面后，已排队的任务仍会继续。</p>
  {data&&<dl className="admin-cover-stats" aria-label="封面保存进度" aria-live="polite"><div><dt>已保存</dt><dd>{data.stats.ready}</dd></div><div><dt>待处理</dt><dd>{data.stats.queued+data.stats.saving}</dd></div><div><dt>保存失败</dt><dd>{data.stats.failed}</dd></div><div><dt>未找到</dt><dd>{data.stats.missing}</dd></div><div><dt>已删除</dt><dd>{data.stats.deleted}</dd></div></dl>}
  <div className="admin-cover-toolbar"><label className="field">查找封面<input aria-label="查找封面" placeholder="书名或作者" value={query} maxLength={120} disabled={busy} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label><button className="button secondary" disabled={busy||loading} onClick={()=>{setError('');setRevision(v=>v+1);}}><RefreshCw size={16} aria-hidden="true"/>刷新</button><span>{data?`共 ${data.total} 条`:''}</span></div>
  {notice&&<p className="admin-notice" role="status">{notice}</p>}{error&&!removing&&<p className="admin-error" role="alert">{error}</p>}
  {loading&&!data&&<p role="status">正在读取封面…</p>}
  <ul className="admin-cover-list" aria-busy={loading}>{data?.items.map(item=><li key={item.id}><CoverThumb item={item}/><div className="admin-cover-copy"><h3>{item.title}</h3><p>{item.author} · {item.owner}</p><span className={`admin-cover-state is-${item.state}`}>{labels[item.state]}</span>{item.state==='failed'&&<small className="admin-cover-failure">{coverErrorText(item.errorCode)}</small>}{item.state==='ready'&&<small>{Math.max(1,Math.round(item.bytes/1024))} KB · {item.savedAt?new Date(item.savedAt).toLocaleDateString('zh-CN'):''}</small>}</div><div className="admin-cover-actions">{item.state==='ready'||item.state==='queued'||item.state==='saving'||item.state==='failed'?<button className="admin-row-button admin-danger-text" disabled={busy||loading} aria-label={`删除封面 ${item.title}`} onClick={()=>{setRemoving(item);setConfirmation('');setError('');}}><Trash2 size={15} aria-hidden="true"/>删除封面</button>:null}{['failed','missing','deleted'].includes(item.state)&&<button className="admin-row-button" disabled={busy||loading} aria-label={`重新保存封面 ${item.title}`} onClick={()=>void mutate('retry',item)}><RefreshCw size={15} aria-hidden="true"/>{item.state==='deleted'?'重新保存':'重试'}</button>}</div></li>)}</ul>
  {!loading&&data&&!data.items.length&&<p className="shared-empty">没有找到封面记录。</p>}
  {data&&data.pages>1&&<nav className="collection-pagination" aria-label="封面管理分页"><button disabled={busy||loading||page<=1} onClick={()=>setPage(v=>v-1)}>上一页</button><span>第 {data.page} / {data.pages} 页</span><button disabled={busy||loading||page>=data.pages} onClick={()=>setPage(v=>v+1)}>下一页</button></nav>}
  {removing&&<Dialog label="删除封面" className="admin-delete-dialog" onClose={()=>{if(!busy){setRemoving(null);setError('');}}}><h2>删除这张封面？</h2><p className="admin-delete-target">{removing.title}</p><p className="small-copy">将从本站删除这张图片，改用文字封面。书籍、EPUB、阅读记录、笔记和琥珀都保留；不会自动重新下载。</p><label className="field">输入完整书名确认<input aria-label="输入完整书名确认" autoComplete="off" value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></label><div className="admin-delete-actions"><button className="button secondary" disabled={busy} onClick={()=>{setRemoving(null);setError('');}}>取消</button><button className="button admin-danger" disabled={busy||confirmation!==removing.title} onClick={()=>void mutate('delete',removing)}>{busy?'正在删除…':'确认删除封面'}</button></div>{error&&<p className="admin-error" role="alert">{error}</p>}</Dialog>}
 </section>;
}
