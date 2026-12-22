'use client';
import {useEffect,useState} from 'react';
import {apiFetch} from '@/lib/auth-client';

type Config={revision:number;custom:boolean;environment:boolean};
const path='/api/admin/isbn';

export default function AdminIsbn(){
 const [saved,setSaved]=useState<Config>(),[code,setCode]=useState('');
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  void apiFetch<Config>(path,{signal:controller.signal}).then(setSaved).catch(()=>{
   if(!controller.signal.aborted)setMessage('读取配置失败，请刷新页面。');
  });
  return ()=>controller.abort();
 },[]);
 async function submit(action:'test'|'save'|'clear'){
  if(!saved||busy)return;
  if(action==='clear'&&!confirm(saved.environment?'清除后台密钥并恢复服务器环境变量？':'清除密钥并停止极速数据补查？'))return;
  setBusy(true);setMessage('');
  try{
   const opts={method:'POST',body:JSON.stringify({action,code:action==='clear'?'':code.trim(),revision:saved.revision})};
   if(action==='test'){
    const result=await apiFetch<{found:boolean}>(path,opts);
    setMessage(result.found?'极速数据已返回测试书目。':'已连接，未查到测试书目。');
   }else{
    setSaved(await apiFetch<Config>(path,opts));setCode('');setMessage('配置已更新。');
   }
  }catch{setMessage(action==='test'?'测试失败，请检查密钥、额度或网络。':'保存失败，请刷新后重试。');}
  finally{setBusy(false);}
 }
 return <section><h2>ISBN 查询</h2>
  {saved&&<div className="admin-account-form">
   <p>极速数据 · {saved.custom?'使用后台密钥':saved.environment?'使用服务器环境变量':'未启用'}</p>
   <label className="field">AppCode<input type="password" autoComplete="off" maxLength={256} placeholder="留空保留原密钥" disabled={busy} value={code} onChange={e=>{setCode(e.target.value);setMessage('');}}/></label>
   <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
    <button className="button secondary" disabled={busy||!(code.trim()||saved.custom||saved.environment)} onClick={()=>void submit('test')}>测试连接</button>
    <button className="button primary" disabled={busy||!code.trim()} onClick={()=>void submit('save')}>保存密钥</button>
    {saved.custom&&<button className="button secondary" disabled={busy} onClick={()=>void submit('clear')}>清除后台密钥</button>}
   </div>
  </div>}
  <p role="status">{message}</p>
 </section>;
}
