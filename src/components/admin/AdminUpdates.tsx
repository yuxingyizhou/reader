'use client';
import {useEffect,useState} from 'react';
import {History,ListChecks,RefreshCw,Settings2} from 'lucide-react';
import styles from './updates.module.css';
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
   }catch{if(controller.signal.aborted)return;delay=4000;setStatus(undefined);}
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
 const message=stage!=='idle'?labels[stage]||stage:available?'有新版本':latest?'已是最新版本':status.checked?'检查未完成':'尚未检查';
 return <section className={styles.panel}>
  <header className={styles.hero}>
   <div>
    <h2>系统更新</h2>
    <div className={styles.version}><code title={current.revision}>{current.version}</code><span role="status">{message}</span></div>
    <p>上次检查 · {stamp(status.checked)}</p>
   </div>
   <button className="button primary" disabled={locked||changed} onClick={()=>void send('check')}><RefreshCw size={16}/>{stage==='checking'?'正在检查':'检查更新'}</button>
  </header>
  {error&&<p role="alert">{error}</p>}
  {latest&&available&&<div className={styles.card}>
   <div className={styles.row}><h3>可用版本 {latest.version}</h3>
    <a href={'https://github.com/yuxingyizhou/reader/compare/'+current.revision+'...'+latest.revision} target="_blank" rel="noreferrer">查看代码变更 ↗</a>
   </div>
   {current.schema===latest.schema?<button className="button primary" disabled={locked||changed} onClick={()=>void send('install',latest)}>停机并更新</button>
    :<p>数据库相关代码有变化，请在服务器上核对迁移和恢复方案后手动升级。</p>}
  </div>}
  <div className={styles.columns}>
   <section className={styles.card}>
    <h3><Settings2 size={18}/>更新偏好</h3>
    <label className={styles.row}>更新渠道
     <select disabled={locked} value={draft.channel} onChange={e=>setDraft({...draft,channel:e.target.value as Settings['channel']})}>
      <option value="stable">正式版 Stable</option><option value="main">主分支 Main</option>
     </select>
    </label>
    <div className={styles.row}>
     <span>自动停机更新</span>
     <button type="button" role="switch" aria-label="自动停机更新" aria-checked={draft.auto} className={styles.toggle} disabled={locked} onClick={()=>setDraft({...draft,auto:!draft.auto})}/>
    </div>
    {draft.auto&&<label className={styles.row}>维护时段（服务器时间）
     <select disabled={locked} value={draft.hour} onChange={e=>setDraft({...draft,hour:Number(e.target.value)})}>
      {Array.from({length:24},(_,hour)=><option value={hour} key={hour}>{hour}:00 – {hour}:59</option>)}
     </select>
    </label>}
    <p>每 6 小时检查并预下载。安装时会暂停服务并备份，阅读、播放和上传会中断。</p>
    <div className={styles.row}>
     <button className="button primary" disabled={locked||!changed} onClick={()=>void send('settings')}>保存设置</button>
     {changed&&<button className="quiet-link" disabled={locked} onClick={()=>setDraft({auto:status.auto,hour:status.hour,channel:status.channel})}>取消修改</button>}
    </div>
   </section>
   <div className={styles.stack}>
    <section className={styles.card}>
     <h3><History size={18}/>历史版本</h3>
     <p>{!status.previous.length&&'首次更新后可回滚。'}回滚会关闭自动安装。</p>
     {status.previous.map(item=><div className={styles.row} key={item.api+item.web}><code>{item.version}</code>
      <button className="button secondary" disabled={locked||changed||item.schema!==current.schema} onClick={()=>void send('rollback',item)}>回滚</button></div>)}
     {status.lastBackup&&<p>最近备份编号 {status.lastBackup}</p>}
    </section>
    <section className={styles.card}>
     <h3><ListChecks size={18}/>更新记录</h3>
     {!status.history.length&&<p>暂无更新记录</p>}
     {status.history.map((item,i)=><div key={i} className={styles.event}><strong>{labels[item.event]||item.event}</strong><p>{stamp(item.time)} · {item.version}</p></div>)}
    </section>
   </div>
  </div>
 </section>;
}
