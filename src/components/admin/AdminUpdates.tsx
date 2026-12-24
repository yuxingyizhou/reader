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

function UpdateHistory({items}:{items:Status['history']}){
 const [index,setIndex]=useState(0);
 const pages=Math.ceil(items.length/3),page=Math.max(0,Math.min(index,pages-1));
 return <section className={styles.card}>
  <div className={styles.row}><h3><ListChecks size={18}/>更新记录</h3><span>共 {items.length} 条</span></div>
  {!items.length&&<p>暂无更新记录</p>}
  <div aria-live="polite" className={pages>1?styles.events:undefined}>
   {items.slice(page*3,page*3+3).map((item,i)=><div key={i} className={styles.event}>
    <strong>{labels[item.event]||item.event}</strong><time>{stamp(item.time)}</time><code>{item.version}</code>
   </div>)}
  </div>
  {pages>1&&<nav className={styles.row} aria-label="更新记录分页">
   <button className="button secondary" disabled={!page} onClick={()=>setIndex(page-1)}>上一页</button>
   <span>{page+1} / {pages}</span>
   <button className="button secondary" disabled={page+1>=pages} onClick={()=>setIndex(page+1)}>下一页</button>
  </nav>}
 </section>;
}

type StorageReport={rss?:{articles:number;history:number;sync:number};total:number;free:number;used:number;backups:number;complete:number;partial:number;extra:number;
 images:null|{count:number;size:number;candidates:number;candidateSize:number}};
function size(bytes:number){
 const unit=bytes>=2**30?3:bytes>=2**20?2:bytes>=1024?1:0;
 return (bytes/1024**unit).toFixed(unit?2:0)+' '+['B','KiB','MiB','GiB'][unit];
}
function StoragePreview({locked}:{locked:boolean}){
 const [data,setData]=useState<StorageReport>(),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 async function scan(){
  setBusy(true);setError(false);setData(undefined);
  try{setData(await apiFetch<StorageReport>(path,{method:'POST',body:JSON.stringify({action:'storage'})}));}
  catch{setError(true);}
  finally{setBusy(false);}
 }
 return <section className={styles.card}>
  <div className={styles.row}><h3>磁盘空间</h3>
   <button className="button secondary" disabled={locked||busy} onClick={()=>void scan()}>{busy?'统计中…':'查看清理预览'}</button>
  </div>
  {error&&<p role="alert">无法读取空间。请确认主机更新器已升级且处于空闲状态。</p>}
  {data&&<div role="status">
   <p>部署分区已用 {size(data.used)} / {size(data.total)}，可用 {size(data.free)}</p>
   <progress style={{width:'100%'}} aria-label="部署分区已用空间" value={data.used} max={data.total}/>
   {data.rss&&<p>数据量 · RSS 归档及正文 {size(data.rss.articles)} · 阅读状态及收藏 {size(data.rss.history)} · 同步文档 {size(data.rss.sync)}</p>}
   <p>备份共 {size(data.backups)} · 完整 {data.complete} 份，未完成 {data.partial} 份</p>
   <p>最近 3 份完整备份之外另有 {size(data.extra)}。</p>
   {data.images?<><p>Reader 镜像 {data.images.count} 个 · 逻辑大小 {size(data.images.size)}</p>
    <p>可复核的旧镜像 {data.images.candidates} 个 · {size(data.images.candidateSize)}</p>
    <small>仅列出未被容器、当前版本、回滚版本或待安装版本引用的无标签镜像。共享层会重复计入，实际可释放空间可能更小。</small></>:<p>暂时无法读取 Docker 镜像信息。</p>}
   <p>仅预览，未删除任何内容。</p>
  </div>}
 </section>;
}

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
    <StoragePreview locked={locked}/>
    <section className={styles.card}>
     <h3><History size={18}/>历史版本 · 最多 3 个</h3>
     <p>{!status.previous.length&&'首次更新后可回滚。'}回滚会关闭自动安装。</p>
     {status.previous.map(item=><div className={styles.row} key={item.api+item.web}><code>{item.version}</code>
      <button className="button secondary" disabled={locked||changed||item.schema!==current.schema} onClick={()=>void send('rollback',item)}>回滚</button></div>)}
     {status.lastBackup&&<p>最近备份编号 {status.lastBackup}</p>}
    </section>
    <UpdateHistory key={status.history[0]?.time} items={status.history}/>
   </div>
  </div>
 </section>;
}
