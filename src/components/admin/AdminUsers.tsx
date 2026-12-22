'use client';
import Link from 'next/link';
import AdminUpdates from './AdminUpdates';
import AdminIsbn from './AdminIsbn';
import AdminMusic from './AdminMusic';
import RegistrationControl from './RegistrationControl';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Music2,BookOpen,Files,Images,KeyRound,LockKeyhole,RefreshCw,Trash2,Users} from 'lucide-react';
import {apiFetch,getConfig,getSession,subscribeIdentity} from '@/lib/auth-client';
import AdminBooks from './AdminBooks';
import AdminCovers from './AdminCovers';
import AdminDeleteConfirm from './AdminDeleteConfirm';
import SharedUploads from '../reader/SharedUploads';
import Dialog from '../shared/Dialog';

type User={id:string;email:string;name:string;role:string;disabled:boolean|number};
type Tab='users'|'books'|'files'|'covers'|'isbn'|'music'|'updates';
const sections=[{id:'users' as const,label:'账号',icon:Users},{id:'books' as const,label:'书目',icon:BookOpen},{id:'files' as const,label:'EPUB 文件',icon:Files},{id:'covers' as const,label:'封面',icon:Images}];
export default function AdminUsers(){
 const [selfHosted,setSelfHosted]=useState(false);
 useEffect(()=>{void getConfig().then(data=>setSelfHosted(!!data.selfHosted)).catch(()=>{});},[]);
 const tabs=selfHosted?[...sections,{id:'isbn' as const,label:'ISBN 查询',icon:BookOpen},{id:'music' as const,label:'网易云音乐',icon:Music2},{id:'updates' as const,label:'系统更新',icon:RefreshCw}]:sections;
 const [allowed,setAllowed]=useState(false),[checking,setChecking]=useState(true),[tab,setTab]=useState<Tab>('users');
 const [users,setUsers]=useState<User[]>([]),[page,setPage]=useState(1),[total,setTotal]=useState(0),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[email,setEmail]=useState(''),[name,setName]=useState(''),[initialPassword,setInitialPassword]=useState(''),[password,setPassword]=useState('');
 const [target,setTarget]=useState<User|null>(null),[changing,setChanging]=useState<User|null>(null),[removing,setRemoving]=useState<User|null>(null);
 const epoch=useRef(0),tabButtons=useRef<(HTMLButtonElement|null)[]>([]);
 useEffect(()=>{
  let live=true;const generation=epoch.current;
  void getSession().then(s=>{if(live&&generation===epoch.current){setAllowed(s?.user.role==='admin');setChecking(false);}}).catch(()=>{if(live&&generation===epoch.current){setError('请登录管理员账户。');setChecking(false);}});
  const unsubscribe=subscribeIdentity(s=>{epoch.current++;setUsers([]);setTotal(0);setPage(1);setTab('users');setEmail('');setName('');setInitialPassword('');setPassword('');setTarget(null);setChanging(null);setRemoving(null);setError('');setNotice('');setBusy(false);setAllowed(s?.user.role==='admin');setChecking(false);});
  return()=>{live=false;epoch.current++;unsubscribe();};
 },[]);
 useEffect(()=>{
  if(!allowed)return;const controller=new AbortController(),generation=epoch.current;setLoading(true);setError('');
  void apiFetch<{items:User[];total:number}>(`/api/admin/users?page=${page}`,{signal:controller.signal}).then(data=>{if(generation===epoch.current&&!controller.signal.aborted){setUsers(data.items);setTotal(data.total);if(page>1&&!data.items.length)setPage(p=>p-1);}}).catch(()=>{if(generation===epoch.current&&!controller.signal.aborted)setError('无法读取账号，请重试。');}).finally(()=>{if(generation===epoch.current&&!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[allowed,page,revision]);
 const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 async function create(event:React.FormEvent){
  event.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');const generation=epoch.current;
  try{await apiFetch('/api/admin/users',{method:'POST',body:JSON.stringify({email,name:name.trim()||'读者',password:initialPassword})});if(generation===epoch.current){setNotice(`已创建「${name.trim()||email}」的账号。`);setEmail('');setName('');setPage(1);refresh();}}
  catch{if(generation===epoch.current)setError('创建失败，请检查邮箱、用户名及至少 12 位密码；邮箱不能重复。');}
  finally{if(generation===epoch.current){setInitialPassword('');setBusy(false);}}
 }
 async function reset(event:React.FormEvent){
  event.preventDefault();if(!target||busy)return;setBusy(true);setError('');setNotice('');const generation=epoch.current;
  try{await apiFetch(`/api/admin/users/${encodeURIComponent(target.id)}/password`,{method:'POST',body:JSON.stringify({password})});if(generation===epoch.current){setNotice(`已重置「${target.name}」的密码。`);setTarget(null);}}
  catch{if(generation===epoch.current)setError('密码未保存，请使用至少 12 位的新密码并重试。');}
  finally{if(generation===epoch.current){setPassword('');setBusy(false);}}
 }
 async function toggle(){
  if(!changing||busy)return;setBusy(true);setError('');setNotice('');const generation=epoch.current;
  try{await apiFetch(`/api/admin/users/${encodeURIComponent(changing.id)}/status`,{method:'POST',body:JSON.stringify({disabled:!changing.disabled})});if(generation===epoch.current){setNotice(`已${changing.disabled?'恢复':'停用'}「${changing.name}」的账号。`);setChanging(null);refresh();}}
  catch{if(generation===epoch.current)setError('操作未完成，请重试。');}
  finally{if(generation===epoch.current)setBusy(false);}
 }
 async function remove(user:User){const generation=epoch.current;await apiFetch(`/api/admin/users/${encodeURIComponent(user.id)}/delete`,{method:'POST',body:JSON.stringify({confirmation:user.email})});if(generation===epoch.current){setNotice(`已删除「${user.name}」及其关联内容。`);refresh();}}
 function choose(next:Tab){setTab(next);setError('');setNotice('');}
 return <div className="site admin-site" data-mode="admin">
  <header className="site-header"><Link className="brand" href="/"><span>朝生暮死<small>ZHAOSHENG MUSI</small></span></Link><nav aria-label="主导航"><Link href="/bookshelf">我的书架</Link><Link href="/">返回书房</Link></nav></header>
  <main className="admin-main"><div className="admin-page-heading"><div><h1>书房管理</h1></div><span className="admin-access"><LockKeyhole size={14} aria-hidden="true"/>仅管理员可见</span></div>
   {checking?<p role="status">正在核对管理权限…</p>:!allowed?<p role="status">请在首页登录管理员账户后访问这里。普通读者不能查看或管理其他账号。</p>:<>
    <div className="admin-tabs" role="tablist" aria-orientation="vertical" aria-label="管理分区">{tabs.map(({id,label,icon:Icon},index)=><button key={id} ref={node=>{tabButtons.current[index]=node;}} type="button" role="tab" id={`admin-tab-${id}`} aria-controls={`admin-panel-${id}`} aria-selected={tab===id} tabIndex={tab===id?0:-1} onClick={()=>choose(id)} onKeyDown={event=>{let next=index;if(event.key==='ArrowRight'||event.key==='ArrowDown')next=(index+1)%tabs.length;else if(event.key==='ArrowLeft'||event.key==='ArrowUp')next=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;else return;event.preventDefault();choose(tabs[next].id);tabButtons.current[next]?.focus();}}><Icon size={17} aria-hidden="true"/>{label}{id==='users'&&<span>{total}</span>}</button>)}</div>
    {notice&&<p role="status" className="admin-notice">{notice}</p>}{error&&!target&&!changing&&<p role="alert" className="admin-error">{error}</p>}
    <section role="tabpanel" id="admin-panel-users" aria-labelledby="admin-tab-users" hidden={tab!=='users'} className="admin-panel">
     {tab==='users'&&<div className="admin-accounts-layout"><section className="admin-create-card" aria-labelledby="admin-create-title"><RegistrationControl/><h2 id="admin-create-title">创建读者账号</h2><form onSubmit={create} className="admin-account-form"><label className="field">邮箱<input type="email" required autoComplete="off" value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="field">用户名（可选）<input maxLength={40} value={name} onChange={e=>setName(e.target.value)}/></label><label className="field">初始密码<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={initialPassword} onChange={e=>setInitialPassword(e.target.value)}/></label><span className="admin-field-help">至少 12 位。</span><button className="button primary" disabled={busy}>{busy?'保存中…':'创建账号'}</button></form></section>
      <section className="admin-users-card" aria-labelledby="admin-users-title"><div className="admin-section-heading"><div><h2 id="admin-users-title">读者账号 <span>{total}</span></h2></div><button className="button secondary admin-small-button" aria-label="刷新账号列表" disabled={loading||busy} onClick={refresh}><RefreshCw size={14} aria-hidden="true"/>{loading?'读取中…':'刷新'}</button></div>
       <div className="admin-table-wrap" aria-busy={loading}><table className="admin-users-table"><thead><tr><th scope="col">读者</th><th scope="col">状态</th><th scope="col">操作</th></tr></thead><tbody>{users.map(user=><tr className="journal-card" key={user.id}><th scope="row"><strong>{user.name}</strong><span>{user.email}</span></th><td><span className={`admin-state ${user.disabled?'disabled':''}`}>{user.role==='admin'?'管理员':user.disabled?'已停用':'可登录'}</span></td><td>{user.role==='admin'?<span className="admin-protected"><LockKeyhole size={13} aria-hidden="true"/>受保护</span>:<div className="admin-user-actions"><button disabled={busy||loading} type="button" className="admin-row-button" aria-label={`重置密码 ${user.email}`} onClick={()=>{setTarget(user);setPassword('');setError('');}}><KeyRound size={13} aria-hidden="true"/>重置密码</button><button disabled={busy||loading} type="button" className="admin-row-button" aria-label={`${user.disabled?'恢复账号':'停用账号'} ${user.email}`} onClick={()=>{setChanging(user);setError('');}}>{user.disabled?'恢复':'停用'}</button><button disabled={busy||loading} type="button" className="admin-row-button admin-danger-text" aria-label={`删除账号 ${user.email}`} onClick={()=>setRemoving(user)}><Trash2 size={13} aria-hidden="true"/>删除</button></div>}</td></tr>)}</tbody></table></div>
       {!users.length&&<p className="shared-empty">{loading?'正在读取账号…':'还没有读者账号。'}</p>}{error&&<button type="button" className="text-button" onClick={refresh}>重新读取账号</button>}
       {total>20&&<nav className="collection-pagination" aria-label="账号管理分页"><button disabled={busy||loading||page<=1} onClick={()=>setPage(p=>p-1)}>上一页</button><span>第 {page} / {Math.max(1,Math.ceil(total/20))} 页</span><button disabled={busy||loading||page*20>=total} onClick={()=>setPage(p=>p+1)}>下一页</button></nav>}
      </section></div>}
    </section><section role="tabpanel" id="admin-panel-books" aria-labelledby="admin-tab-books" hidden={tab!=='books'} className="admin-panel">
     {tab==='books'&&<AdminBooks onDeleted={title=>setNotice(`已删除《${title}》及其关联内容。`)}/>}
    </section><section role="tabpanel" id="admin-panel-files" aria-labelledby="admin-tab-files" hidden={tab!=='files'} className="admin-panel">
     {tab==='files'&&<SharedUploads management/>}
    </section>
    <section role="tabpanel" id="admin-panel-covers" aria-labelledby="admin-tab-covers" hidden={tab!=='covers'} className="admin-panel">{tab==='covers'&&<AdminCovers/>}</section>
    {selfHosted&&<section role="tabpanel" id="admin-panel-updates" aria-labelledby="admin-tab-updates" hidden={tab!=='updates'} className="admin-panel">{tab==='updates'&&<AdminUpdates/>}</section>}
    {selfHosted&&<section role="tabpanel" id="admin-panel-isbn" aria-labelledby="admin-tab-isbn" hidden={tab!=='isbn'} className="admin-panel">{tab==='isbn'&&<AdminIsbn/>}</section>}
    {selfHosted&&<section role="tabpanel" id="admin-panel-music" aria-labelledby="admin-tab-music" hidden={tab!=='music'} className="admin-panel">{tab==='music'&&<AdminMusic/>}</section>}
    {target&&<Dialog label="重置账号密码" className="admin-form-dialog" onClose={()=>{if(!busy){setTarget(null);setPassword('');setError('');}}}><h2>重置密码</h2><p className="admin-dialog-target">{target.name}<small>{target.email}</small></p><form onSubmit={reset}><label className="field">新密码<input autoFocus type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} disabled={busy} onChange={event=>setPassword(event.target.value)}/></label><p className="admin-field-help">至少 12 位。原密码会在保存后失效。</p>{error&&<p role="alert" className="admin-error">{error}</p>}<div className="admin-delete-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>{setTarget(null);setPassword('');setError('');}}>取消</button><button className="button primary" disabled={busy}>{busy?'保存中…':'保存新密码'}</button></div></form></Dialog>}
    {changing&&<Dialog label={changing.disabled?'恢复读者账号':'停用读者账号'} className="admin-form-dialog" onClose={()=>{if(!busy){setChanging(null);setError('');}}}><h2>{changing.disabled?'恢复这个账号？':'暂时停用这个账号？'}</h2><p className="admin-dialog-target">{changing.name}<small>{changing.email}</small></p><p className="admin-dialog-copy">{changing.disabled?'恢复后，读者可以重新登录。':'停用后，读者将无法登录。已有书架和阅读记录保留，之后可以恢复。'}</p>{error&&<p role="alert" className="admin-error">{error}</p>}<div className="admin-delete-actions"><button className="button secondary" disabled={busy} onClick={()=>{setChanging(null);setError('');}}>取消</button><button className="button primary" disabled={busy} onClick={()=>void toggle()}>{busy?'保存中…':changing.disabled?'确认恢复':'确认停用'}</button></div></Dialog>}
    {removing&&<AdminDeleteConfirm key={removing.id} kind="user" label={removing.name} confirmation={removing.email} onClose={()=>setRemoving(null)} onDelete={()=>remove(removing)}/>}
   </>}
  </main>
 </div>;
}
