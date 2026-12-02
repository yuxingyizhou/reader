'use client';
import {useEffect,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {RssFeishuSettings as Settings} from '@/lib/library/rss';
import styles from './rss.module.css';

export default function RssFeishuSettings(){
 const [saved,setSaved]=useState<Settings|null>(null),[enabled,setEnabled]=useState(false),[time,setTime]=useState('08:00'),[timezone,setTimezone]=useState('Asia/Shanghai');
 const [webhook,setWebhook]=useState(''),[secret,setSecret]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 function apply(s:Settings){setSaved(s);setEnabled(s.enabled);setTime(s.time);setTimezone(s.timezone);setWebhook('');setSecret('');}
 useEffect(()=>{const controller=new AbortController();void libraryApi.rssFeishu(controller.signal).then(s=>{if(!controller.signal.aborted)apply(s);}).catch(()=>{if(!controller.signal.aborted)setMessage('飞书设置读取失败，请重新打开窗口。');});return()=>controller.abort();},[]);
 async function save(disconnect=false){
  if(!saved||busy)return;
  setBusy(true);setMessage('');
  try{const s=await libraryApi.saveRssFeishu({enabled:disconnect?false:enabled,time,timezone,revision:saved.revision,...(disconnect?{disconnect:true}:webhook.trim()?{webhook:webhook.trim(),secret}: {})});apply(s);setMessage(disconnect?'已解除绑定。':'设置已保存。');}
  catch{setMessage('保存失败，请检查 Webhook、时间或重新打开窗口。');}
  finally{setBusy(false);}
 }
 async function test(){if(busy)return;setBusy(true);setMessage('');try{await libraryApi.testRssFeishu();setMessage('测试消息已发送，请检查飞书群。');}catch{setMessage('测试未确认成功，请检查机器人地址、签名和群安全设置；避免频繁重试。');}finally{setBusy(false);}}
 return <section className={styles.rangeSettings} aria-label="飞书每日简报">
  <h3>飞书每日简报</h3>
  <form onSubmit={event=>{event.preventDefault();void save();}}>
   <label className="field"><span><input type="checkbox" checked={enabled} disabled={busy||!saved} onChange={event=>setEnabled(event.target.checked)}/> 每日自动推送</span></label>
   <label className="field">发送时间<input type="time" value={time} required disabled={busy||!saved} onChange={event=>setTime(event.target.value)}/></label>
   <label className="field">时区<select value={timezone} disabled={busy||!saved} onChange={event=>setTimezone(event.target.value)}><option value="Asia/Shanghai">中国标准时间 UTC+8</option><option value="Asia/Tokyo">日本标准时间 UTC+9</option><option value="UTC">UTC</option></select></label>
   <label className="field">机器人 Webhook<input type="password" autoComplete="off" maxLength={300} placeholder={saved?.configured?'已绑定，留空保留':'https://open.feishu.cn/open-apis/bot/v2/hook/…'} value={webhook} disabled={busy||!saved} onChange={event=>setWebhook(event.target.value)}/></label>
   <label className="field">签名密钥（可选）<input type="password" autoComplete="off" maxLength={512} placeholder="重新绑定时填写" value={secret} disabled={busy||!saved||!webhook.trim()} onChange={event=>setSecret(event.target.value)}/></label>
   <div className={styles.actions}>
    <button className="button primary" disabled={busy||!saved||(enabled&&!saved.configured&&!webhook.trim())}>保存设置</button>
    <button className="button secondary" type="button" disabled={busy||!saved?.configured||!!webhook.trim()} onClick={()=>void test()}>测试推送</button>
    {saved?.configured&&<button type="button" disabled={busy} onClick={()=>{if(confirm('解除飞书机器人绑定？'))void save(true);}}>解除绑定</button>}
   </div>
  </form>
  {saved?.nextRunAt&&<p className={styles.meta}>下次计划：{new Date(saved.nextRunAt).toLocaleString('zh-CN',{timeZone:saved.timezone})}</p>}
  {saved?.lastRun&&<p className={styles.meta}>最近简报：{saved.lastRun.day} · {({running:'处理中',sent:'已发送',failed:'发送失败',unknown:'结果未知',cancelled:'已取消'})[saved.lastRun.status]} · 新增 {saved.lastRun.articles} 篇 · 失败 {saved.lastRun.failed} 个来源</p>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
