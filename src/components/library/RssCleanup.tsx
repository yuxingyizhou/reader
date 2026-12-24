'use client';
import {useEffect,useRef,useState} from 'react';
import {apiFetch,getConfig,getSession} from '@/lib/auth-client';
import styles from './cleanup.module.css';

type Options={days:number;articles:boolean;history:boolean;auto:boolean};
type Report={articles:number;history:number;bytes:number;token:string};
const path='/api/local/rss-cleanup';
const initial={days:30,articles:true,history:false,auto:false};
function size(bytes:number){
 const power=bytes>=1048576?2:bytes>=1024?1:0;
 return (bytes/1024**power).toFixed(power?1:0)+' '+['B','KiB','MiB'][power];
}
export default function RssCleanup({onChanged}:{onChanged:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [enabled,setEnabled]=useState(false),[open,setOpen]=useState(false);
 const [saved,setSaved]=useState(initial),[options,setOptions]=useState(initial);
 const [report,setReport]=useState<Report|null>(null),[message,setMessage]=useState('');
 const [confirm,setConfirm]=useState<'clean'|'settings'|null>(null),[busy,setBusy]=useState(false);
 useEffect(()=>{void Promise.all([getConfig(),getSession()]).then(([c,s])=>setEnabled(!!c.selfHosted&&!!s&&!s.user.isAnonymous)).catch(()=>{});},[]);
 const valid=options.articles||options.history;
 const changed=options.auto!==saved.auto||(options.auto&&(options.days!==saved.days||options.articles!==saved.articles||options.history!==saved.history));
 useEffect(()=>{
  if(!open||!valid)return;
  const ctrl=new AbortController();
  apiFetch<Report>(path,{method:'POST',body:JSON.stringify({...options,action:'preview'}),signal:ctrl.signal})
   .then(r=>{if(!ctrl.signal.aborted)setReport(r);})
   .catch(()=>{if(!ctrl.signal.aborted)setMessage('预览失败，请重新打开。');});
  return ()=>ctrl.abort();
 },[open,options,valid]);
 function update(p:Partial<Options>){
  setOptions({...options,...p});setReport(null);setMessage('');
 }
 async function show(){
  setMessage('');setConfirm(null);setReport(null);setBusy(true);dialog.current?.showModal();
  try{
   const p=await apiFetch<Options>(path);
   setSaved(p);setOptions(p);setOpen(true);
  }catch{setMessage('暂时无法读取清理设置。');}
  finally{setBusy(false);}
 }
 async function submit(action:'clean'|'settings'){
  if(!report)return;
  setBusy(true);
  try{
   await apiFetch(path,{method:'POST',body:JSON.stringify({...options,action,token:report.token})});
   if(action==='settings'){setSaved(options.auto?options:initial);setMessage('自动清理设置已保存。');}
   else{update({});setMessage('已完成清理。');onChanged();}
  }catch{update({});setMessage('未能确认结果，已重新获取预览。');}
  finally{setConfirm(null);setBusy(false);}
 }
 if(!enabled)return null;
 return <>
  <button className={styles.trigger} onClick={()=>void show()}>清理 RSS 数据</button>
  <dialog className={styles.modal} ref={dialog} aria-labelledby="cleanup-title" onCancel={e=>{if(busy)e.preventDefault();}} onClose={()=>setOpen(false)}>
   <header><h2 id="cleanup-title">{confirm?'确认清理范围':'清理 RSS 数据'}</h2><button disabled={busy} aria-label="关闭" onClick={()=>dialog.current?.close()}>×</button></header>
   {open&&!confirm&&<fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
    <div className={styles.days}>{[30,90,180].map(days=><button key={days} aria-pressed={days===options.days} onClick={()=>update({days})}>保留 {days} 天</button>)}</div>
    <label><input type="checkbox" checked={options.articles} onChange={e=>update({articles:e.target.checked})}/>清理更早的已读文章<span>{report&&options.articles?report.articles+' 篇':''}</span></label>
    <label><input type="checkbox" checked={options.history} onChange={e=>update({history:e.target.checked})}/>清理更早的阅读历史<span>{report&&options.history?report.history+' 条':''}</span></label>
    <div className={styles.estimate} role="status">预计减少的数据量<strong>{report?size(report.bytes):valid?'—':'0 B'}</strong></div>
    <p>仅清理当前账号，保留未读、收藏和手动保存的文章。</p>
    <label><input type="checkbox" checked={options.auto} onChange={e=>update({auto:e.target.checked})}/>每日自动清理</label>
    <footer>
     {changed&&<button disabled={!report||busy} onClick={()=>options.auto?setConfirm('settings'):void submit('settings')}>{options.auto?'保存自动清理':'关闭自动清理'}</button>}
     <button className={styles.primary} disabled={!report||!(report.articles+report.history)||busy} onClick={()=>setConfirm('clean')}>预览清理</button>
    </footer>
   </fieldset>}
   {confirm&&report&&<>
    <p>{confirm==='settings'?'每日自动清理，首次将在 24 小时后执行。':'本次清理将立即执行。'}保留最近 {options.days} 天。</p>
    <p>{confirm==='settings'?'当前符合条件的有':''}{options.articles&&report.articles+' 篇已读文章 '}{options.history&&report.history+' 条阅读历史'}</p>
    <p>{options.history?'清除已读标记和阅读时间，保留的相关文章会显示为未读。':'保留已读标记和阅读时间。'}清理会同步至其他设备，无法撤销。</p>
    <footer><button disabled={busy} onClick={()=>setConfirm(null)}>取消</button><button className={styles.danger} disabled={busy} onClick={()=>void submit(confirm)}>{confirm==='settings'?'启用自动清理':'确认清理'}</button></footer>
   </>}
   {message&&<p role="status">{message}</p>}
  </dialog>
 </>;
}
