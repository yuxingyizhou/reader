'use client';
import {useEffect,useState} from 'react';
import {History,ListChecks,RefreshCw,Settings2} from 'lucide-react';
import Dialog from '../shared/Dialog';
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

type Entry={id:string;kind:'backup'|'partial'|'migration';time:number;size:number;locked:boolean;incomplete?:boolean;due?:boolean};
type Policy={keep:number;failedDays:number};
type StorageReport={rss?:{articles:number;history:number;sync:number};total:number;free:number;used:number;backups:number;
 usage?:{database:number|null;files:number|null};items?:Entry[];policy?:Policy;token?:string;
 images:null|{count:number;size:number;candidates:number;candidateSize:number}};
function size(bytes?:number|null){
 if(bytes==null)return '未获取';
 const unit=bytes>=2**30?3:bytes>=2**20?2:bytes>=1024?1:0;
 return (bytes/1024**unit).toFixed(unit?2:0)+' '+['B','KiB','MiB','GiB'][unit];
}
const kinds={backup:'更新备份',partial:'未完成',migration:'迁移备份'};
function StoragePreview({locked}:{locked:boolean}){
 const [data,setData]=useState<StorageReport>(),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [policy,setPolicy]=useState<Policy>(),[selected,select]=useState<string[]>([]),[page,setPage]=useState(0);
 const items=data?.items??[],pages=Math.ceil(items.length/5);
 const disabled=busy||locked;
 const chosen=items.filter(i=>selected.includes(i.id));
 const bytes=chosen.reduce((n,i)=>n+i.size,0);
 const post=<T,>(body:object)=>apiFetch<T>(path,{method:'POST',body:JSON.stringify(body)},60000);
 async function run(action:'storage'|'cleanup'|'retention',images=false){
  if(disabled)return;
  if(action==='cleanup'){
   const detail=images?'清理未引用的 Reader 旧镜像？共享层可能保留。':
    '清理选中的 '+chosen.length+' 份备份，预计释放 '+size(bytes)+'？'+
    (chosen.some(i=>i.kind==='migration')?' 将永久删除迁移前的数据库卷、文件卷和配置，无法再用这份备份恢复。':' 删除后无法恢复。');
   if(!window.confirm(detail))return;
  }
  if(action==='retention'&&!window.confirm('保存后，超出保留范围的备份将在下次维护时被永久清理。迁移备份仅手动清理。'))return;
  setBusy(true);setNotice('');
  let done='';
  try{
   if(action==='retention'){await post({action,...policy});done='保留设置已保存。';}
   if(action==='cleanup'){await post({action,ids:images?['images']:selected,token:data?.token});done='已清理。';}
   const result=await post<StorageReport>({action:'storage'});
   setData(result);setPolicy(result.policy);setNotice(done);
  }catch{
   setData(undefined);setNotice(done+'请刷新核对清理结果和更新器状态。');
  }finally{setBusy(false);select([]);setPage(0);}
 }
 return <section className={styles.card}>
  <div className={styles.row}><h3>备份与存储管理</h3>
   <button className="button secondary" disabled={disabled} onClick={()=>void run('storage')}>{busy?'处理中…':data?'刷新':'查看空间'}</button>
  </div>
  {notice&&<p role="status">{notice}</p>}
  {data&&<>
   <div><p>部署分区已用 {size(data.used)} / {size(data.total)}，可用 {size(data.free)}</p>
    <progress className={styles.space} aria-label="部署分区已用空间" value={data.used} max={data.total}/></div>
   <div className={styles.metrics}>
    <div>数据库卷<strong>{size(data.usage?.database)}</strong></div>
    <div>文件卷<strong>{size(data.usage?.files)}</strong></div>
    <div>备份合计<strong>{items.some(i=>i.incomplete)?'≥ ':''}{size(data.backups)}</strong></div>
    <div>镜像逻辑大小<strong>{size(data.images?.size)}</strong></div>
   </div>
   {data.rss&&<p>数据库内 · RSS 归档及正文 {size(data.rss.articles)} · 阅读状态及收藏 {size(data.rss.history)} · 同步文档 {size(data.rss.sync)}</p>}
   {policy&&data.items?<fieldset disabled={disabled} className={styles.storage}>
    <h3>历史备份 · {items.length} 份</h3>
    {!items.length&&<p>暂无备份</p>}
    {items.slice(page*5,page*5+5).map(i=><label key={i.id} className={styles.backup}>
     <input type="checkbox" disabled={i.locked||(!selected.includes(i.id)&&selected.length>=20)} checked={selected.includes(i.id)}
      onChange={e=>select(e.target.checked?[...selected,i.id]:selected.filter(id=>id!==i.id))}/>
     <span>{kinds[i.kind]}{i.locked?' · 已保护':i.due?' · 待自动清理':''}<time>{stamp(i.time)}</time></span>
     <span>{i.incomplete?'未核实':size(i.size)}</span>
    </label>)}
    {pages>1&&<div className={styles.row}><button className="button secondary" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
     {page+1} / {pages}<button className="button secondary" disabled={page+1>=pages} onClick={()=>setPage(page+1)}>下一页</button></div>}
    {!!items.length&&<div className={styles.row}><p>已选 {chosen.length} 份 · 预计释放 {size(bytes)}</p>
     <button className="button secondary" disabled={!chosen.length} onClick={()=>void run('cleanup')}>清理选中备份</button></div>}
    <details><summary>自动清理设置</summary>
     <label className={styles.row}>完整更新备份<select value={policy.keep} onChange={e=>setPolicy({...policy,keep:Number(e.target.value)})}>
      {[1,3,5,10].map(n=><option key={n} value={n}>保留最近 {n} 份</option>)}</select></label>
     <label className={styles.row}>未完成备份<select value={policy.failedDays} onChange={e=>setPolicy({...policy,failedDays:Number(e.target.value)})}>
      {[7,14,30,0].map(n=><option key={n} value={n}>{n?'保留 '+n+' 天':'不自动清理'}</option>)}</select></label>
     <div className={styles.row}>迁移备份仅手动清理<button className="button primary" disabled={policy.keep===data.policy?.keep&&policy.failedDays===data.policy?.failedDays} onClick={()=>void run('retention')}>保存保留策略</button></div>
    </details>
    {data.images?<div className={styles.row}><p>未引用旧镜像 {data.images.candidates} 个 · {size(data.images.candidateSize)}</p>
     <button className="button secondary" disabled={!data.images.candidates} onClick={()=>void run('cleanup',true)}>清理旧镜像</button>
    </div>:<p>暂时无法读取镜像信息。</p>}
   </fieldset>:<p>升级宿主机更新器后可管理备份。</p>}
  </>}
 </section>;
}
export default function AdminUpdates(){
 const [confirming,confirmRelease]=useState<{action:string;release:Release}>();
 const [offline,setOffline]=useState(false);
 const [target,setTarget]=useState<Release>();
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
    setOffline(false);setStatus(result);
    if(result.stage==='idle'&&result.current)setTarget(old=>old&&old.api===result.current.api&&old.web===result.current.web?undefined:old);
    if(result.stage!=='idle')confirmRelease(undefined);
    if(result.enabled){
     setDraft(old=>old??{channel:result.channel,auto:result.auto,hour:result.hour});
     if(result.stage!=='idle')delay=2000;
    }
   }catch{if(controller.signal.aborted)return;delay=4000;setOffline(true);confirmRelease(undefined);}
   if(!controller.signal.aborted)timer=setTimeout(poll,delay);
  }
  void poll();
  return()=>{controller.abort();clearTimeout(timer);};
 },[epoch]);
 async function send(action:string,release?:Release,approved=false){
  if(busy)return;
  if(release&&!approved){confirmRelease({action,release});return;}
  confirmRelease(undefined);setTarget(release);
  setBusy(true);setError('');
  try{
   await apiFetch(path,{method:'POST',body:JSON.stringify({action,...(action==='settings'?draft:{}),api:release?.api,web:release?.web})});
   if(action==='rollback'||action==='settings')setDraft(undefined);
  }catch{setError('请求未确认，请查看更新历史后再操作。');}
  finally{setBusy(false);refresh(n=>n+1);}
 }
 const connecting=<div className={styles.connection} role="status"><RefreshCw size={24}/>
  <strong>{target?'正在等待 '+target.version+' 恢复服务':offline?'更新服务暂时无法连接':'正在连接更新服务'}</strong>
  {offline&&<><span>每 4 秒自动重连，无需重复提交。</span><button className="button secondary" onClick={()=>refresh(n=>n+1)}>立即重试</button></>}
 </div>;
 if(!status)return connecting;
 if(!status.enabled)return <p>尚未连接主机更新服务。请按部署指南安装 Reader Updater。</p>;
 if(!draft)return <p>读取设置中…</p>;
 const {current,latest,stage}=status;
 const locked=offline||busy||stage!=='idle';
 const changed=draft.channel!==status.channel||draft.hour!==status.hour||draft.auto!==status.auto;
 const available=latest&&(latest.api!==current.api||latest.web!==current.web);
 const message=stage!=='idle'?labels[stage]||stage:available?'有新版本':latest?'已是最新版本':status.checked?'检查未完成':'尚未检查';
 return <section className={styles.panel}>
  {confirming&&<Dialog label="确认切换版本" className={styles.confirm} onClose={()=>confirmRelease(undefined)}>
   <h2>{confirming.action==='rollback'?'回滚版本':'停机更新'}</h2>
   <p><code>{current.version}</code> → <code>{confirming.release.version}</code></p>
   <p>服务会短暂停止，阅读、音乐播放和文件上传都会中断。请先保存进度，等待上传完成。</p>
   <div className={styles.actions}>
    <button className="button secondary" onClick={()=>confirmRelease(undefined)}>取消</button>
    <button className="button primary" disabled={locked||changed} onClick={()=>void send(confirming.action,confirming.release,true)}>{confirming.action==='rollback'?'确认回滚':'确认停机更新'}</button>
   </div>
  </Dialog>}
  {offline?connecting:stage!=='idle'&&stage!=='checking'?<div className={styles.connection} role="status"><strong>{message}</strong>{target?.version}</div>:null}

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
