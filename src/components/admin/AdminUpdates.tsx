'use client';
import {useEffect,useState} from 'react';
import {apiFetch} from '@/lib/auth-client';

type Release={version:string;revision:string;schema:string;web:string;api:string};
type Settings={channel:'main'|'stable';auto:boolean;hour:number};
type Status=Settings&{enabled:boolean;stage:string;current:Release;previous:Release[];latest:Release|null;
 checked:number;lastBackup:string|null;history:{time:number;event:string;version:string}[]};
const path='/api/admin/updates';
const labels:Record<string,string>={idle:'空闲',checking:'正在检查并下载镜像',pulling:'正在校验目标镜像',stopping:'正在暂停服务',
 backup:'正在备份数据',starting:'正在启动并检查新版本',recovering:'正在恢复原版本',manual:'自动恢复失败，请登录服务器检查',
 installed:'切换成功',restored:'已恢复原版本',failed:'操作失败，请查看主机更新日志'};
const stamp=(time:number)=>time?new Date(time*1000).toLocaleString():'尚未检查';

export default function AdminUpdates(){
 const [status,setStatus]=useState<Status>(),[draft,setDraft]=useState<Settings>();
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[epoch,refresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>;
  async function poll(){
   let delay=15000;
   try{
    const result=await apiFetch<Status>(path,{signal:controller.signal});
    if(controller.signal.aborted)return;
    setStatus(result);
    if(result.enabled){
     setDraft(old=>old??{channel:result.channel,auto:result.auto,hour:result.hour});
     if(result.stage!=='idle')delay=2000;
    }
   }catch{delay=4000;setStatus(undefined);}
   if(!controller.signal.aborted)timer=setTimeout(poll,delay);
  }
  void poll();
  return()=>{controller.abort();clearTimeout(timer);};
 },[epoch]);
 async function send(action:string,release?:Release){
  if(busy)return;
  if(release&&!window.confirm('切换至 '+release.version+' 将暂停服务，阅读、播放和上传会中断。确认继续？'))return;
  setBusy(true);setError('');
  try{
   await apiFetch(path,{method:'POST',body:JSON.stringify({action,...(action==='settings'?draft:{}),api:release?.api,web:release?.web})});
   if(action==='rollback'||action==='settings')setDraft(undefined);
  }catch{setError('请求未确认，请查看更新历史后再操作。');}
  finally{setBusy(false);refresh(n=>n+1);}
 }
 if(!status)return <p role="status">正在连接更新服务。停机期间会自动重连。</p>;
 if(!status.enabled)return <p>尚未连接主机更新服务。请按部署指南安装 Reader Updater。</p>;
 if(!draft)return <p>读取设置中…</p>;
 const {current,latest,stage}=status;
 const locked=busy||stage!=='idle';
 const changed=draft.channel!==status.channel||draft.hour!==status.hour||draft.auto!==status.auto;
 const available=latest&&(latest.api!==current.api||latest.web!==current.web);
 return <section className="admin-create-card" style={{maxWidth:720}}>
  <h2>系统更新</h2>
  <p>当前版本 {current.version} · {current.revision.slice(0,10)}</p>
  <p role="status">{labels[stage]} · 上次检查 {stamp(status.checked)}</p>
  {error&&<p role="alert">{error}</p>}
  <button className="button" disabled={locked||changed} onClick={()=>void send('check')}>检查更新</button>
  {latest&&(available?<div>
   <h3>可用版本 {latest.version}</h3>
   <a href={'https://github.com/yuxingyizhou/reader/compare/'+current.revision+'...'+latest.revision} target="_blank" rel="noreferrer">查看代码变更</a>
   {current.schema===latest.schema?<p><button className="button primary" disabled={locked||changed} onClick={()=>void send('install',latest)}>停机并更新</button></p>
    :<p>数据库相关代码有变化，请在服务器上核对迁移和恢复方案后手动升级。</p>}
  </div>:<p>已是当前渠道最新版本。</p>)}
  <h3>更新偏好</h3>
  <div className="admin-account-form">
   <label className="field">更新渠道<select disabled={locked} value={draft.channel} onChange={e=>setDraft({...draft,channel:e.target.value as Settings['channel']})}>
    <option value="stable">正式版 Stable</option><option value="main">主分支 Main</option>
   </select></label>
   <label><input type="checkbox" checked={draft.auto} disabled={locked} onChange={e=>setDraft({...draft,auto:e.target.checked})}/> 自动停机更新</label>
   {draft.auto&&<label className="field">每日维护时段（服务器时间）<select disabled={locked} value={draft.hour} onChange={e=>setDraft({...draft,hour:Number(e.target.value)})}>
    {Array.from({length:24},(_,hour)=><option value={hour} key={hour}>{hour}:00 – {hour}:59</option>)}
   </select></label>}
   <p>每 6 小时检查并预下载。安装时直接暂停服务并备份，正在进行的操作会中断。</p>
   <button className="button" disabled={locked||!changed} onClick={()=>void send('settings')}>保存设置</button>
  </div>
  <h3>历史版本</h3>
  {status.previous.length===0&&<p>首次更新后可回滚。回滚会关闭自动安装。</p>}
  {status.previous.map(item=><p key={item.api+item.web}>{item.version} <button className="button" disabled={locked||changed} onClick={()=>void send('rollback',item)}>回滚并关闭自动安装</button></p>)}
  {status.lastBackup&&<p>最近备份编号 {status.lastBackup}</p>}
  <h3>更新记录</h3>
  {status.history.map((item,i)=><p key={i}>{stamp(item.time)} · {item.version} · {labels[item.event]}</p>)}
 </section>;
}
