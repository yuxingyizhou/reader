'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {LibraryBook} from '@/lib/library/models';
import type {WereadAnnualReport} from '@/lib/weread/annual';
import {annualLibraryReport} from '@/lib/library/report';
import {coverImageUrl} from '@/lib/bookshelf/cover-image';
import {Distribution} from './Distribution';
import styles from './report.module.css';
const hours=(seconds:number)=>`${(seconds/3600).toLocaleString('zh-CN',{maximumFractionDigits:1})} 小时`;
function loadCover(url:string):Promise<HTMLImageElement|null>{return new Promise(resolve=>{const img=new Image();const timer=window.setTimeout(()=>{img.src='';resolve(null);},4000);img.onload=()=>{clearTimeout(timer);resolve(img);};img.onerror=()=>{clearTimeout(timer);resolve(null);};img.src=url;});}
export default function ReadingWrappedDialog({books,onClose}:{books:LibraryBook[];onClose:()=>void}){
 const [year,setYear]=useState(new Date().getFullYear()),[source,setSource]=useState<'library'|'weread'>('library'),[key,setKey]=useState(''),[remote,setRemote]=useState<WereadAnnualReport|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[imageUrl,setImageUrl]=useState(''),[renderError,setRenderError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),request=useRef<AbortController|null>(null),local=useMemo(()=>annualLibraryReport(books,year),[books,year]),activeRemote=remote?.year===year?remote:null;
 const hasReport=source==='library'||!!activeRemote;
 useEffect(()=>{const node=dialog.current,previous=document.activeElement;if(node&&!node.open)node.showModal();return ()=>{request.current?.abort();node?.close();if(previous instanceof HTMLElement)previous.focus();};},[]);
 async function fetchAnnual(){request.current?.abort();const abort=new AbortController();request.current=abort;setLoading(true);setError('');setRemote(null);const apiKey=key;setKey('');try{const response=await fetch('/api/library/weread/annual',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({apiKey,year}),signal:abort.signal});const data=await response.json() as {report:WereadAnnualReport;error?:{code:string}};if(!response.ok)throw Error(data.error?.code||'UNAVAILABLE');if(!abort.signal.aborted)setRemote(data.report);}catch(e){if(!abort.signal.aborted){const code=e instanceof Error?e.message:'';setError(({KEY_REJECTED:'临时 Key 无效或已过期，请重新获取。',UPSTREAM_RATE_LIMITED:'微信读书请求过于频繁，请稍后再试。',FORMAL_ACCOUNT_REQUIRED:'请先登录正式账户。',WEREAD_DISABLED:'微信读书接入尚未启用。',UPGRADE_REQUIRED:'微信读书接口需要升级，请联系管理员。',UPSTREAM_TIMEOUT:'微信读书响应超时，请重试。'} as Record<string,string>)[code]||'微信读书年度数据获取失败，请检查临时 Key 后重试。');}}finally{if(!abort.signal.aborted)setLoading(false);}}
 function changeYear(next:number){request.current?.abort();setLoading(false);setYear(next);setKey('');setRemote(null);setError('');}
 useEffect(()=>{
  let active=true,url='';setImageUrl('');setRenderError('');if(!hasReport)return;
  async function paint(){
   await document.fonts.ready;if(!active)return;
   const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1500;const ctx=canvas.getContext('2d');if(!ctx)throw Error('CANVAS_UNAVAILABLE');
   const css=getComputedStyle(dialog.current!),bg=css.getPropertyValue('--color-bg').trim(),ink=css.getPropertyValue('--color-text').trim(),muted=css.getPropertyValue('--color-text-muted').trim(),accent=css.getPropertyValue('--color-accent').trim(),border=css.getPropertyValue('--color-border').trim();
   ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1500);ctx.textBaseline='top';
   const text=(value:string,x:number,y:number,size:number,color=ink,width=940)=>{ctx.fillStyle=color;ctx.font=`${size}px sans-serif`;let output=value;while(ctx.measureText(output).width>width&&output.length>1)output=output.slice(0,-2)+'…';ctx.fillText(output,x,y);};
   text('朝生暮死',70,65,25,muted);text(`${year} 阅读年度`,70,135,66);text(source==='weread'?'来源：微信读书年度记录':'来源：本人书库 · 按完成日期',70,225,27,muted);
   const values=source==='weread'&&activeRemote?[{v:hours(activeRemote.totalReadSeconds),label:'年度阅读时长'},{v:activeRemote.readDays===null?'—':`${activeRemote.readDays} 天`,label:'阅读天数'}]:[{v:`${local.count} 本`,label:'本年读完'},{v:`${local.pages.toLocaleString()} 页`,label:'已知书目页数'},{v:`${local.fiveStarCount} 本`,label:'五星之选'}];
   values.forEach((v,i)=>{const x=70+i*(940/values.length);text(v.v,x,325,values.length===2?49:43,ink,940/values.length-20);text(v.label,x,395,25,muted);});
   text(source==='weread'?'每月阅读时长（小时）':'每月读完（本）',70,490,30);
   const monthly=source==='weread'&&activeRemote?activeRemote.months.map(v=>v===null?null:v/3600):local.months,max=Math.max(1,...monthly.map(v=>v||0));
   monthly.forEach((value,i)=>{const x=75+i*78,height=(value||0)/max*190;ctx.fillStyle=border;ctx.fillRect(x,560,40,190);ctx.fillStyle=accent;ctx.fillRect(x,750-height,40,height);text(value===null?'—':String(Math.round(value*10)/10),x-6,525,18,muted,70);text(String(i+1),x+7,775,22,muted);});
   const featured=source==='weread'&&activeRemote?activeRemote.topBooks.slice(0,5).map(b=>({title:b.title,author:b.author,note:hours(b.seconds),cover:null as string|null})):local.books.slice().sort((a,b)=>(b.details.rating||0)-(a.details.rating||0)).slice(0,5).map(b=>{const candidate=coverImageUrl(b,'M');let cover:string|null=null;if(candidate){const parsed=new URL(candidate,location.origin);if(parsed.origin===location.origin&&parsed.pathname.startsWith('/api/book-covers/'))cover=parsed.href;}return {title:b.title,author:b.author,note:b.details.rating?`${b.details.rating} 星`:'未评分',cover};});
   text(source==='weread'?'读得最久的书':'这一年的书',70,860,32);
   for(let i=0;i<featured.length;i++){const b=featured[i],y=925+i*76;let cover:HTMLImageElement|null=null;if(b.cover)cover=await loadCover(b.cover);if(!active)return;if(cover)ctx.drawImage(cover,70,y,38,57);else {ctx.fillStyle=accent;ctx.fillRect(70,y,5,48);}text(b.title,130,y,26,ink,650);text(b.author,130,y+34,19,muted,650);text(b.note,820,y+10,22,muted,190);}
   if(!featured.length)text(source==='library'?'尚无带完成日期的已读书籍':'本年度未返回书目记录',70,940,26,muted);
   const foot=source==='weread'?'年度时长采用微信读书年度总量；月度缺项以 — 显示。':`${local.undatedCount} 本已读书缺有效完成日期 · 本年 ${local.missingPages} 本缺页数`;
   text(foot,70,1360,23,muted);text(source==='library'?'累计时长不计入年度；卡片仅保存在本机。':'卡片仅保存在本机；临时 Key 不保存在书库。',70,1405,22,muted);
   const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('EXPORT_FAILED')),'image/png'));if(!active)return;url=URL.createObjectURL(blob);setImageUrl(url);
  }
  void paint().catch(()=>{if(active)setRenderError('卡片生成失败，请重新选择年份重试。');});return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
 },[year,source,local,activeRemote,hasReport]);
 return <dialog ref={dialog} className={styles.dialog} aria-labelledby="reading-wrapped-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <div className={styles.dialogHeader}><h2 id="reading-wrapped-title">年度阅读卡片</h2><button onClick={onClose} aria-label="关闭年度阅读卡片">关闭</button></div>
  <div className={styles.controls}><label>年份<input type="number" min={2000} max={new Date().getFullYear()} value={year} onChange={e=>{const next=Number(e.target.value);if(next>=2000&&next<=new Date().getFullYear())changeYear(next);}}/></label><label>数据来源<select value={source} onChange={e=>{request.current?.abort();setLoading(false);setKey('');setSource(e.target.value as typeof source);setError('');}}><option value="library">本人书库</option><option value="weread">微信读书年度数据</option></select></label>{source==='weread'&&<><label>微信读书临时 API Key<input type="password" value={key} autoComplete="off" onChange={e=>setKey(e.target.value)} placeholder="仅用于本次获取"/></label><button disabled={loading||!key.trim()} onClick={()=>void fetchAnnual()}>{loading?'正在获取…':'获取年度数据'}</button></>}</div>
  {source==='weread'&&<p className={styles.muted}>临时 Key 经本站服务端向微信读书获取所选年度记录，不保存；书架同步的累计时长不作为年度时长。</p>}
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  {source==='library'&&<><div className={styles.reportSummary}><div><strong>{local.count}</strong>本年读完</div><div><strong>{local.pages}</strong>已知书目页数</div><div><strong>{local.averageRating?.toFixed(1)||'—'}</strong>本人均分</div></div><p className={styles.muted}>{local.undatedCount} 本已读书缺有效完成日期，需在书籍详情补充后才能归入年度；本年 {local.missingPages} 本缺页数。</p></>}
  {source==='weread'&&activeRemote&&<><div className={styles.reportSummary}><div><strong>{hours(activeRemote.totalReadSeconds)}</strong>年度阅读时长</div><div><strong>{activeRemote.readDays??'—'}</strong>阅读天数</div>{activeRemote.summary.map((s,i)=><div key={`${s.label}-${i}`}><strong>{s.value}</strong>{s.label}</div>)}</div><div className={styles.reportBody}><Distribution title="阅读类别（小时）" rows={activeRemote.categories.map(c=>({label:c.name,count:Math.round(c.seconds/360)/10}))}/><Distribution title="阅读时段（分钟）" rows={activeRemote.hourly.map(h=>({label:`${h.hour} 时`,count:h.seconds===null?null:Math.round(h.seconds/60)}))}/></div></>}
  {imageUrl?<img className={styles.poster} src={imageUrl} width={1080} height={1500} alt={`${year} 年${source==='weread'?'微信读书':'本人书库'}年度阅读卡片预览`}/>:hasReport&&!renderError?<p role="status">正在生成图片…</p>:null}
  {renderError&&<p role="alert" className={styles.error}>{renderError}</p>}
  <div className={styles.actions}>{imageUrl&&<a href={imageUrl} download={`阅读年度-${source}-${year}.png`}>下载 PNG</a>}<button onClick={onClose}>完成</button></div>
 </dialog>;
}
