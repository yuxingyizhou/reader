'use client';
import {useEffect,useState} from 'react';
import {apiFetch,getConfig} from '@/lib/auth-client';

export default function RegistrationControl(){
 const [enabled,setEnabled]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  void getConfig().then(config=>{
   if(!controller.signal.aborted&&config.selfHosted)setEnabled(config.registrationEnabled);
  }).catch(()=>setError('无法读取注册设置，请刷新。'));
  return()=>controller.abort();
 },[]);
 async function toggle(){
  setBusy(true);setError('');
  try{
   const result=await apiFetch<{enabled:boolean}>('/api/admin/registration',{method:'POST',body:JSON.stringify({enabled:!enabled})});
   setEnabled(result.enabled);
  }catch{setError('注册设置未保存，请重试。');}
  finally{setBusy(false);}
 }
 if(error&&enabled===null)return <p role="alert">{error}</p>;
 if(enabled===null)return null;
 return <section style={{marginBottom:24}}>
  <label><input type="checkbox" checked={enabled} disabled={busy} onChange={()=>void toggle()}/> 开放注册</label>
  <p className="admin-field-help" role="status">{enabled?'访客可在登录窗口自行注册读者账号。':'目前仅管理员可创建账号。已有账号可正常登录。'}</p>
  {error&&<p role="alert">{error}</p>}
 </section>;
}
