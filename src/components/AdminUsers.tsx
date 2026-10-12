'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {apiFetch,getSession,subscribeIdentity} from '@/lib/auth-client';
type User={id:string;email:string;name:string;role:string;disabled:boolean|number};
export default function AdminUsers(){
 const [allowed,setAllowed]=useState(false),[users,setUsers]=useState<User[]>([]),[page,setPage]=useState(1),[total,setTotal]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[email,setEmail]=useState(''),[name,setName]=useState(''),[password,setPassword]=useState(''),[target,setTarget]=useState<User|null>(null);
 const epoch=useRef(0);
 useEffect(()=>{let live=true;const generation=epoch.current;void getSession().then(s=>{if(live&&generation===epoch.current)setAllowed(s?.user.role==='admin');}).catch(()=>{if(live&&generation===epoch.current)setError('请登录管理员账户。');});const unsubscribe=subscribeIdentity(s=>{epoch.current++;setUsers([]);setEmail('');setName('');setPassword('');setTarget(null);setError('');setBusy(false);setAllowed(s?.user.role==='admin');});return()=>{live=false;epoch.current++;unsubscribe();};},[]);
 async function load(){if(!allowed)return;const generation=epoch.current;try{const data=await apiFetch<{items:User[];total:number}>(`/api/admin/users?page=${page}`);if(generation===epoch.current){setUsers(data.items);setTotal(data.total);}}catch{if(generation===epoch.current)setError('无法读取账号，请检查管理员权限。');}}
 useEffect(()=>{void load();},[allowed,page]);
 async function create(e:React.FormEvent){e.preventDefault();if(busy)return;setBusy(true);setError('');const generation=epoch.current;try{
  if(target)await apiFetch(`/api/admin/users/${encodeURIComponent(target.id)}/password`,{method:'POST',body:JSON.stringify({password})});
  else await apiFetch('/api/admin/users',{method:'POST',body:JSON.stringify({email,name,password})});
  if(generation===epoch.current){setTarget(null);setEmail('');setName('');await load();}
 }catch{if(generation===epoch.current)setError('保存失败，请检查邮箱、用户名及至少 12 位密码；邮箱不能重复。');}finally{setPassword('');setBusy(false);}}
 async function toggle(user:User){if(busy||!confirm(`${user.disabled?'恢复':'停用'}「${user.name}」的账号？`))return;setBusy(true);try{await apiFetch(`/api/admin/users/${encodeURIComponent(user.id)}/status`,{method:'POST',body:JSON.stringify({disabled:!user.disabled})});await load();}catch{setError('操作未完成，请重新载入账号。');}finally{setBusy(false);}}
 return <div className="site"><header className="site-header"><Link className="brand" href="/">纸间</Link><nav><Link href="/bookshelf">我的书架</Link><Link href="/">返回书房</Link></nav></header><main className="shelf-main"><div className="eyebrow">ACCOUNT MANAGEMENT</div><h1>管理阅读账号</h1>{!allowed?<p role="status">请在首页登录管理员账户后访问这里。普通读者不能查看或管理其他账号。</p>:<>
 <p>先创建约十个邮箱密码账号，再分别交给读者登录。这里不会发送邮件。</p>
 <section className="shelf-tools"><form onSubmit={create}><h2>{target?`重置「${target.name}」的密码`:'创建读者账号'}</h2>{!target&&<><label className="field">邮箱<input type="email" required autoComplete="off" value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="field">用户名<input required maxLength={40} value={name} onChange={e=>setName(e.target.value)}/></label></>}<label className="field">{target?'新密码':'初始密码'}<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="button primary" disabled={busy}>{busy?'保存中…':target?'保存新密码':'创建账号'}</button>{target&&<button type="button" className="text-button" onClick={()=>{setTarget(null);setPassword('');}}>取消</button>}</form></section>
 <div className="journal-list">{users.map(u=><article className="journal-card" key={u.id}><h3>{u.name}</h3><p>{u.email} · {u.role==='admin'?'管理员':u.disabled?'已停用':'可登录'}</p>{u.role!=='admin'&&<><button disabled={busy} className="text-button" onClick={()=>{setTarget(u);setPassword('');}}>重置密码</button><button disabled={busy} className="text-button" onClick={()=>void toggle(u)}>{u.disabled?'恢复账号':'停用账号'}</button></>}</article>)}</div><div className="shelf-pagination"><button disabled={busy||page<=1} onClick={()=>setPage(page-1)}>上一页</button><span>{page} / {Math.max(1,Math.ceil(total/20))}</span><button disabled={busy||page*20>=total} onClick={()=>setPage(page+1)}>下一页</button></div></>}{error&&<p role="alert" className="inline-error">{error}</p>}</main></div>;
}
