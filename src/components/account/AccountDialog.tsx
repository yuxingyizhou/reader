'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {apiFetch,getConfig,getSession,subscribeIdentity,signIn,signOut,changePassword,changeAdminEmail,type SessionView} from '@/lib/auth-client';
import Dialog from '../shared/Dialog';

export default function AccountDialog({onClose,onChanged,readingActive=false,onNavigate}:{onClose:()=>void;onChanged?:()=>void;readingActive?:boolean;onNavigate?:(path:string)=>void}){
 const [session,setSession]=useState<SessionView>(null),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[nextPassword,setNextPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [config,setConfig]=useState<Awaited<ReturnType<typeof getConfig>>>(),[register,setRegister]=useState(false),[secret,setSecret]=useState(''),[editEmail,setEditEmail]=useState(false);
 useEffect(()=>{
  let live=true;
  void getConfig().then(c=>{if(live)setConfig(c);}).catch(()=>{});
  void getSession().then(s=>{if(live)setSession(s);}).catch(()=>{if(live)setError('账户服务暂时不可用。');});
  const unsub=subscribeIdentity(s=>{setSession(s);setPassword('');setNextPassword('');setRegister(false);setEditEmail(false);});
  return()=>{live=false;unsub();};
 },[]);
 const formal=session&&!session.user.isAnonymous,setup=config?.setupRequired,disabled=busy||readingActive;
 async function run(work:()=>Promise<void>){
  if(disabled)return;
  setBusy(true);setError('');setNotice('');
  try{await work();onChanged?.();}
  catch(e){
   const code=String(e);
   if(code.includes('REGISTRATION_CLOSED')){setRegister(false);setConfig(await getConfig().catch(()=>undefined));}
   setError(code.includes('ACTIVE_VISIT')||code.includes('ACTIVE_READING')?'请先结束当前阅读，再操作账户。':
    code.includes('EMAIL_TAKEN')?'该邮箱已被使用。':code.includes('REGISTRATION_CLOSED')?'管理员已关闭注册。':
    code.includes('SETUP_SECRET_REQUIRED')?'请检查服务器的初始化密钥。':code.includes('RATE_LIMIT')?'尝试过于频繁，请稍后再试。':
    code.includes('INVALID')||code.includes('UNAUTHORIZED')?'邮箱或密码不正确，请重试。':'账户操作未完成，请重试。');
  }finally{setPassword('');setNextPassword('');setSecret('');setBusy(false);}
 }
 async function login(){
  if(setup||register){
   await apiFetch(setup?'/api/auth/setup':'/api/auth/register',{method:'POST',body:JSON.stringify(setup?{email,password,newPassword:nextPassword,secret}:{email,password})});
   setConfig({...config!,setupRequired:false});setRegister(false);
   setNotice(setup?'初始化完成，请使用新密码登录。':'注册成功，请登录。');
  }
  await signIn(email.trim(),setup?nextPassword:password);
  setNotice('');
 }
 const emailField=<label className="field">{editEmail?'新邮箱':'邮箱'}<input type="email" required maxLength={254} autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>;
 const current=<label className="field">{formal?'当前密码':setup?'初始密码':'密码'}<input type="password" required minLength={register?12:1} maxLength={128} autoComplete={register?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label>;
 const next=<label className="field">新密码<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" placeholder="至少 12 位" value={nextPassword} onChange={e=>setNextPassword(e.target.value)}/></label>;
 return <Dialog label="阅读账户" onClose={onClose}>
  <h2>{formal?'我的账户':setup?'初始化管理员':register?'注册阅读账户':'登录阅读账户'}</h2>
  {formal?<><p>{session.user.email}</p>
   {session.user.role==='admin'&&<>
    <p><Link href="/admin/users" onClick={e=>{if(onNavigate){e.preventDefault();onNavigate('/admin/users');}}}>管理用户账户 →</Link></p>
    {config?.selfHosted&&<button type="button" className="button secondary" disabled={disabled} onClick={()=>{setEditEmail(!editEmail);setEmail('');setPassword('');setNextPassword('');setError('');setNotice('');}}>{editEmail?'返回修改密码':'修改邮箱'}</button>}
   </>}
   <form onSubmit={e=>{e.preventDefault();void run(async()=>{
    if(editEmail){await changeAdminEmail(email,password);setNotice('邮箱已修改，其他设备需重新登录。');}
    else{await changePassword(password,nextPassword);setNotice('密码已修改，其他设备需重新登录。');}
   });}}>
    {editEmail&&emailField}{current}{!editEmail&&next}
    <button className="button" disabled={disabled}>{editEmail?'保存邮箱':'修改密码'}</button>
   </form>
   <button className="button" disabled={disabled} onClick={()=>void run(signOut)}>退出登录</button>
  </>:<>
   <form onSubmit={e=>{e.preventDefault();void run(login);}}>
    {emailField}{current}{setup&&next}
    {setup&&config.setupSecret&&<label className="field">服务器初始化密钥<input type="password" autoComplete="off" required value={secret} onChange={e=>setSecret(e.target.value)}/></label>}
    {register&&<p className="small-copy">密码至少 12 位。邮箱用作登录名，无需验证码。</p>}
    <button className="button primary" disabled={disabled}>{busy?'请稍候…':setup?'修改密码并登录':register?'注册并登录':'登录'}</button>
    {config?.registrationEnabled&&<button type="button" className="button secondary" disabled={disabled} onClick={()=>{setRegister(!register);setPassword('');setError('');setNotice('');}}>{register?'返回登录':'注册账号'}</button>}
   </form>
  </>}
  {readingActive&&<p role="status">当前正在阅读，请先结束阅读。笔记可以留空。</p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p className="inline-error" role="alert">{error}</p>}
 </Dialog>;
}
