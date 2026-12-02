'use client';
import {useEffect,useState} from 'react';
import {LibraryApiError,libraryApi} from '@/lib/library/api';
import type {RssFeishuSettings as Settings} from '@/lib/library/rss';
import styles from './rss.module.css';

const clockPart=(value:string,max:number)=>/^\d{1,2}$/.test(value)&&Number(value)<=max?value.padStart(2,'0'):null;
const errors:Record<string,string>={
 FEISHU_NOT_CONFIGURED:'请先填写并保存机器人凭证。',
 FEISHU_INVALID_WEBHOOK:'请检查飞书群机器人 Webhook 地址。',
 FEISHU_ENCRYPTION_UNAVAILABLE:'当前凭证无法加密或读取。请重新绑定机器人，仍然失败时联系管理员。',
 FEISHU_MIGRATIONS_REQUIRED:'飞书设置所需的数据库迁移尚未应用，请联系管理员。',
 FEISHU_DELIVERY_UNKNOWN:'飞书送达状态未知。请先检查群里是否收到消息。',
 RATE_LIMITED:'请间隔 60 秒后再测试。',
 REVISION_CONFLICT:'设置已更新，请重新打开窗口再保存。',
};
const rejections:Record<number,string>={
 19001:'机器人 Webhook 无效，请复制当前群机器人的地址。',
 19021:'签名校验失败，请核对飞书签名密钥。',
 19022:'飞书 IP 白名单拦截了 Reader 的请求。',
 19024:'消息未命中飞书关键词，请检查机器人关键词是否包含 Reader。',
};
function describeError(error:unknown,fallback:string){
 if(!(error instanceof LibraryApiError))return fallback;
 if(error.message==='FEISHU_REJECTED'){
  const code=error.providerCode;
  if(typeof code==='number'&&Number.isSafeInteger(code)&&code!==0)return (rejections[code]??'飞书拒绝了请求。')+`（飞书 ${code}）`;
  if(Number.isSafeInteger(error.providerStatus))return `飞书拒绝了请求（HTTP ${error.providerStatus}）。`;
 }
 return errors[error.message]??fallback;
}
export default function RssFeishuSettings(){
 const [saved,setSaved]=useState<Settings|null>(null),[enabled,setEnabled]=useState(false),[hour,setHour]=useState('08'),[minute,setMinute]=useState('00'),[timezone,setTimezone]=useState('Asia/Shanghai');
 const [webhook,setWebhook]=useState(''),[secret,setSecret]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const validHour=clockPart(hour,23),validMinute=clockPart(minute,59);
 const time=validHour&&validMinute?`${validHour}:${validMinute}`:null;
 function apply(s:Settings){
  const [storedHour,storedMinute]=s.time.split(':');
  setSaved(s);setEnabled(s.enabled);setHour(storedHour);setMinute(storedMinute);setTimezone(s.timezone);setWebhook('');setSecret('');
 }
 useEffect(()=>{const controller=new AbortController();void libraryApi.rssFeishu(controller.signal).then(s=>{if(!controller.signal.aborted)apply(s);}).catch(error=>{if(!controller.signal.aborted)setMessage(describeError(error,'飞书设置读取失败，请重新打开窗口。'));});return()=>controller.abort();},[]);
 async function save(disconnect=false){
  if(!saved||busy||!disconnect&&!time)return;
  setBusy(true);setMessage('');
  try{const s=await libraryApi.saveRssFeishu({enabled:disconnect?false:enabled,time:time??saved.time,timezone,revision:saved.revision,...(disconnect?{disconnect:true}:webhook.trim()?{webhook:webhook.trim(),secret}: {})});apply(s);setMessage(disconnect?'已解除绑定。':'设置已保存。');}
  catch(error){setMessage(describeError(error,'保存失败，请检查 Webhook、时间或重新打开窗口。'));}
  finally{setBusy(false);}
 }
 async function test(){if(busy)return;setBusy(true);setMessage('');try{await libraryApi.testRssFeishu();setMessage('测试消息已发送，请检查飞书群。');}catch(error){setMessage(describeError(error,'Reader 暂时无法完成测试，请稍后再试。'));}finally{setBusy(false);}}
 const disabled=busy||!saved;
 return <section className={styles.feishuSettings} aria-label="飞书每日简报">
  <form onSubmit={event=>{event.preventDefault();void save();}}>
   <div className={styles.feishuHeading}>
    <h3>飞书每日简报</h3>
    <label className={styles.feishuToggle}><input type="checkbox" checked={enabled} disabled={disabled} onChange={event=>setEnabled(event.target.checked)}/>每日自动推送一次</label>
   </div>
   <div className={styles.feishuFields}>
    <fieldset className={styles.feishuField} disabled={disabled}>
     <legend>发送时间</legend>
     <div className={styles.feishuTime}>
      <label><input type="number" inputMode="numeric" min={0} max={23} step={1} required aria-label="小时"
       value={hour} onChange={event=>setHour(event.target.value)} onBlur={()=>{if(validHour)setHour(validHour);}}/>时</label>
      <label><input type="number" inputMode="numeric" min={0} max={59} step={1} required aria-label="分钟"
       value={minute} onChange={event=>setMinute(event.target.value)} onBlur={()=>{if(validMinute)setMinute(validMinute);}}/>分</label>
     </div>
     {saved&&!time&&<small className={styles.meta}>小时填 0–23，分钟填 0–59。</small>}
    </fieldset>
    <label className={styles.feishuField}>时区
     <select value={timezone} disabled={disabled} onChange={event=>setTimezone(event.target.value)}>
      <option value="Asia/Shanghai">中国标准时间 UTC+8</option>
      <option value="Asia/Tokyo">日本标准时间 UTC+9</option>
      <option value="UTC">UTC</option>
     </select>
    </label>
    <label className={styles.feishuField}>机器人 Webhook
     <input type="password" autoComplete="off" maxLength={300} placeholder={saved?.configured?'已绑定，留空保留':'粘贴飞书机器人 Webhook 地址'} value={webhook} disabled={disabled} onChange={event=>setWebhook(event.target.value)}/>
    </label>
    <label className={styles.feishuField}>签名密钥（可选）
     <input type="password" autoComplete="off" maxLength={512} placeholder="重新绑定时填写" value={secret} disabled={disabled||!webhook.trim()} onChange={event=>setSecret(event.target.value)}/>
    </label>
   </div>
   <div className={styles.feishuFooter}>
    <div className={styles.actions}>
     <button className="button primary" disabled={busy||!saved||!time||(enabled&&!saved.configured&&!webhook.trim())}>保存设置</button>
     <button className="button secondary" type="button" disabled={busy||!saved?.configured||!!webhook.trim()} onClick={()=>void test()}>测试推送</button>
     {saved?.configured&&<button type="button" disabled={busy} onClick={()=>{if(confirm('解除飞书机器人绑定？'))void save(true);}}>解除绑定</button>}
    </div>
    {(saved?.nextRunAt||saved?.lastRun)&&<div className={styles.feishuRun}>
     {saved.nextRunAt&&<p className={styles.meta}>下次计划：{new Date(saved.nextRunAt).toLocaleString('zh-CN',{timeZone:saved.timezone})}</p>}
     {saved.lastRun&&<p className={styles.meta}>最近简报：{saved.lastRun.day} · {({running:'处理中',sent:'已发送',failed:'发送失败',unknown:'结果未知',cancelled:'已取消'})[saved.lastRun.status]} · 新增 {saved.lastRun.articles} 篇 · 失败 {saved.lastRun.failed} 个来源</p>}
    </div>}
   </div>
   {message&&<p className={styles.feishuStatus} role="status">{message}</p>}
  </form>
 </section>;
}
