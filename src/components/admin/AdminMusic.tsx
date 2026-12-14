'use client';
import {useEffect,useState} from 'react';
import {apiFetch,ApiError} from '@/lib/auth-client';

type Settings={base:string;enabled:boolean;revision:number};
const path='/api/admin/music';
export default function AdminMusic(){
 const [saved,setSaved]=useState<Settings>(),[base,setBase]=useState(''),[enabled,setEnabled]=useState(false);
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 function load(row:Settings){setSaved(row);setBase(row.base);setEnabled(row.enabled);setConfirm(false);}
 useEffect(()=>{
  const controller=new AbortController();
  void apiFetch<Settings>(path,{signal:controller.signal}).then(load).catch(()=>{if(!controller.signal.aborted)setError('读取设置失败，请刷新页面。');});
  return()=>controller.abort();
 },[]);
 const changed=base.trim().replace(/\/+$/,'')!==saved?.base;
 const replacing=!!saved?.base&&changed;
 async function submit(test:boolean){
  if(!saved||busy)return;
  setBusy(true);setNotice('');setError('');
  try{
   const init={method:'POST',body:JSON.stringify({base,enabled,revision:saved.revision,confirm,test})};
   if(test){
    await apiFetch(path,init);
    setNotice('服务已返回有效的扫码密钥。测试未保存设置，也未登录账号。');
   }else{
    load(await apiFetch<Settings>(path,init));
    setNotice(enabled?'已启用网易云音乐。刷新已打开的阅读页即可使用。':'已保存，网易云音乐已关闭。');
   }
  }catch(e){
   const code=e instanceof ApiError?e.code:'';
   setError(code==='REVISION_CONFLICT'?'其他管理员已修改设置，请刷新后重试。':
    code==='MUSIC_API_BASE_INVALID'?'请填写 HTTPS 服务地址，不含账号、密码、查询参数或片段。':
    code==='MUSIC_HOST_UNAVAILABLE'?'服务器无法解析到公网地址，请检查域名。':
    test?'未能获取扫码密钥，请检查服务地址及接口兼容性。':'设置未保存，请稍后重试。');
  }finally{setBusy(false);}
 }
 return <section className="admin-create-card" style={{maxWidth:680}}>
  <h2>网易云音乐</h2>
  {saved&&<form className="admin-account-form" onSubmit={e=>{e.preventDefault();void submit(false);}}>
   <label><input type="checkbox" disabled={busy} checked={enabled} onChange={e=>{setEnabled(e.target.checked);setNotice('');}}/> 启用网易云音乐</label>
   <label className="field">API 服务地址<input type="url" placeholder="https://music.example.com" required={enabled} maxLength={1024} disabled={busy} value={base} onChange={e=>{setBase(e.target.value);setConfirm(false);setNotice('');setError('');}}/></label>
   <p className="admin-field-help">推荐自行部署 <a href="https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced" target="_blank" rel="noopener noreferrer">NeteaseCloudMusicApi Enhanced</a>，填写可信的 API 根地址。服务会处理用户扫码登录后的凭证。请勿填写歌曲、歌单或官网链接。</p>
   {replacing&&<label><input type="checkbox" disabled={busy} checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> 确认更换地址并解除所有用户的音乐绑定。用户需要重新扫码。</label>}
   <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
    <button type="button" className="button secondary" disabled={busy||!base.trim()} onClick={()=>void submit(true)}>测试连接</button>
    <button className="button primary" disabled={busy||replacing&&!confirm||!changed&&enabled===saved.enabled}>保存设置</button>
   </div>
  </form>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
