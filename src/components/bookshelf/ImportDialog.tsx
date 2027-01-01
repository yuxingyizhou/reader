'use client';
import WereadLinks from './WereadLinks';
import WereadKey from '../bookshelf/WereadKey';
import {useEffect,useRef,useState} from 'react';
import {planWereadBatches} from '@/lib/weread/client';
import type {WereadSyncPreview} from '@/lib/weread/types';
import {apiFetch,getSession,subscribeIdentity} from '@/lib/auth-client';
import {shelfApi,shelfError} from '@/lib/bookshelf/api';
import {normalizeCandidate} from '@/lib/bookshelf/normalize';
import {libraryApi} from '@/lib/library/api';
import {categoryRefill,applyRefill,initialProgress,type Refill} from '@/lib/bookshelf/category-refill';
import {parseShelfFile} from '@/lib/bookshelf/files';
import {initialImportChoice,runShelfImport} from '@/lib/bookshelf/import-runner';
import type {ImportPreviewData,ImportChoice,ImportMatch,ImportBatchRow,ImportProgress,ShelfStatus} from '@/lib/bookshelf/types';
import Dialog from '../shared/Dialog';
import UploadEpub from '../reader/UploadEpub';
import ImportPreview from './ImportPreview';
import IsbnBatchImport from './IsbnBatchImport';
import {statusLabel} from './BookCard';
import IsbnLookup from './IsbnLookup';
import {applyOpenLibraryMetadata,type OpenLibraryFields} from '@/lib/bookshelf/open-library';
import type {ShelfMetadata} from '@/lib/bookshelf/types';
function clock(seconds:number){
 return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':');
}
export default function ImportDialog({userId,onClose,onImported}:{userId:string;onClose:()=>void;onImported:()=>void}){
 const [library,setLibrary]=useState<OpenLibraryFields&{coverUrl?:string|null;sourceUrl?:string|null}>({});
 const [fileMode,setFileMode]=useState('auto');
 const [refill,setRefill]=useState<Refill|null>(null);
 const [outcome,setOutcome]=useState(initialProgress),[finished,setFinished]=useState(false);
 const refillText=useRef('');
 const remaining=refill?refill.changes.length-outcome.saved-outcome.existing-outcome.failed.length:0;
 const [more,setMore]=useState(false);
 const [tab,setTab]=useState<'manual'|'isbn'|'epub'|'file'|'weread'>('isbn'),[key,setKey]=useState(''),[title,setTitle]=useState(''),[author,setAuthor]=useState(''),[isbn,setIsbn]=useState(''),[status,setStatus]=useState<ShelfStatus>('want');
 const [rematch,setRematch]=useState(false);
 const [preview,setPreview]=useState<ImportPreviewData|null>(null),[choices,setChoices]=useState<Record<string,ImportChoice>>({}),[matches,setMatches]=useState<ImportMatch[]>([]),[confirmed,setConfirmed]=useState<Set<string>>(new Set()),[progress,setProgress]=useState<ImportProgress|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[enabled,setEnabled]=useState(false),[formal,setFormal]=useState(false);
 const live=useRef(true),ctrl=useRef(new AbortController()),rows=useRef<ImportBatchRow[]|null>(null);
 const [changes,setChanges]=useState<WereadSyncPreview[]>([]),[syncNote,setSyncNote]=useState('');
 const [view,setView]=useState<'links'|'new'|'sync'>('links');
 const weRead=tab==='weread'&&preview!==null;
 const existing=new Set(matches.filter(m=>m.duplicateId||m.candidates.length).map(m=>m.rowId));
 const fresh=preview?.items.filter(i=>!existing.has(i.rowId))??[];
 const differenceCount=changes.reduce((sum,b)=>sum+b.rows.length,0);
 const boundRows=new Set(matches.filter(m=>m.duplicateId).map(m=>m.rowId));
 const boundExternalIds=new Set(preview?.items.filter(i=>boundRows.has(i.rowId)).map(i=>i.externalId));
 const valid=()=>live.current&&!ctrl.current.signal.aborted;
 useEffect(()=>{live.current=true;ctrl.current=new AbortController();const captured=ctrl.current;void fetch('/api/bookshelf/config',{cache:'no-store',signal:captured.signal}).then(r=>r.json() as Promise<{wereadImportEnabled?:boolean}>).then(d=>{if(valid()&&!captured.signal.aborted)setEnabled(d.wereadImportEnabled===true);}).catch(()=>{});void getSession().then(session=>{if(valid()&&!captured.signal.aborted)setFormal(Boolean(session?.user.id===userId&&!session.user.isAnonymous));});const sub=subscribeIdentity(s=>{if(s?.user.id!==userId){ctrl.current.abort();live.current=false;setKey('');setPreview(null);setMatches([]);setChoices({});rows.current=null;onClose();}});
  return()=>{live.current=false;ctrl.current.abort();rows.current=null;sub();};},[userId]);
 function close(){ctrl.current.abort();live.current=false;setKey('');setPreview(null);setChoices({});setMatches([]);rows.current=null;onClose();}
 async function prepare(p:ImportPreviewData,secret?:string){const all:ImportMatch[]=[];for(let i=0;i<p.items.length;i+=500){if(!valid())return;const validRows=p.items.slice(i,i+500).filter(x=>!x.issues.length);if(validRows.length)all.push(...await shelfApi.match(validRows));}if(!valid())return;
  const next:Record<string,ImportChoice>={},byRow=new Map(all.map(m=>[m.rowId,m]));for(const i of p.items)next[i.rowId]=initialImportChoice(i,byRow.get(i.rowId),false);
  if(secret){
   const targets=p.items.flatMap(i=>{
    const match=all.find(m=>m.rowId===i.rowId);
    const entryId=match?.duplicateId||(match?.candidates.length===1?match.candidates[0].id:null);
    return entryId&&!i.issues.length?[{entryId,externalId:i.externalId}]:[];
   });
   const batches:WereadSyncPreview[]=[];
   let failed=0,checked=0;
   for(const group of planWereadBatches(targets)){
    if(!valid())return;
    setSyncNote('正在核对微信阅读记录 '+checked+' / '+targets.length);
    try{
     const {preview}=await apiFetch<{preview:WereadSyncPreview}>('/api/bookshelf/weread/sync/preview',{method:'POST',signal:ctrl.current.signal,body:JSON.stringify({apiKey:secret,externalIds:group.map(t=>t.externalId),importTargets:group.map(t=>t.entryId)})});
     if(preview.rows.length)batches.push(preview);
     failed+=preview.failed.length;
     checked+=group.length;
    }catch{failed=targets.length-checked+failed;break;}
   }
   if(!valid())return;
   setChanges(batches);
   setView(all.some(m=>m.candidates.length||m.duplicateId)?'links':'new');
   setSyncNote(failed?failed+' 本未能核对，已保留原记录。请稍后重新预览。':targets.length&&!batches.length?'已有书籍的状态和微信时长均无变化。':'');
  }
  setRematch(false);setPreview(p);setMatches(all);setChoices(next);setConfirmed(new Set(p.items.filter(x=>x.status).map(x=>x.rowId)));setProgress(null);rows.current=null;
 }
 function explain(e:unknown){const s=String(e);if(/INVALID_CSV|INVALID_JSON|UNKNOWN_FIELD|EMPTY_FILE/.test(s))return '文件内容或列格式不正确，请按模板填写 CSV 或 JSON。';return shelfError(e);}
 async function run(f:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await f();}catch(e){if(valid())setError(explain(e));}finally{if(valid())setBusy(false);}}
 async function file(f:File){
  setRefill(null);setOutcome(initialProgress());setFinished(false);refillText.current='';
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
  if(!valid())return;
  const json=f.name.toLowerCase().endsWith('.json');
  const header=text.split(/\r?\n/,1)[0];
  if(fileMode==='category'||(fileMode==='auto'&&!json&&(/readerEntryId/.test(header)||['openLibraryEditionId','startedDate','category'].every(c=>header.includes(c))))){
   const overview=await libraryApi.overview(ctrl.current.signal);
   if(valid()){refillText.current=text;setRefill(categoryRefill(text,overview.books));}
   return;
  }
  await prepare(parseShelfFile(text,json?'json':'csv'));
 }
 async function confirmRefill(){
  if(!refill||!refill.changes.length)return;
  let plan=refill;
  if(finished){
   const latest=await libraryApi.overview(ctrl.current.signal);
   if(!valid())return;
   plan=categoryRefill(refillText.current,latest.books);
   setRefill(plan);setOutcome(initialProgress());
  }
  setFinished(false);
  try{
   await applyRefill(plan,libraryApi.refillCategories,setOutcome,valid);
  }catch(e){
   if(valid())setError(e instanceof Error&&e.message==='RATE_LIMITED'?'服务仍在限流，请稍后重试剩余书籍。':'请检查登录状态后重试。');
  }
  finally{if(valid()){setFinished(true);onImported();}}
 }
 async function weread(){let secret=key.trim();setKey('');try{const session=await getSession();if(!session||session.user.id!==userId||!valid())return;
  const r=await fetch('/api/bookshelf/weread/preview',{method:'POST',credentials:'same-origin',cache:'no-store',signal:ctrl.current.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:secret})});const d=await r.json() as {error?:{message:string};preview:ImportPreviewData};if(!valid())return;if(!r.ok){setError(d.error?.message||'微信书架暂时不可用。');return;}await prepare(d.preview,secret);
 }finally{secret='';if(valid())setKey('');}}
 async function confirmSync(){
  for(const batch of changes){
   if(!valid())return;
   try{await apiFetch('/api/bookshelf/weread/sync/commit',{method:'POST',body:JSON.stringify({token:batch.token}),signal:ctrl.current.signal});}
   catch{setError('同步未完成。已确认的批次会保留，请重新预览剩余差异。');return;}
   if(!valid())return;
   const synced=new Map(batch.rows.map(row=>[row.externalId,row]));
   const byRow=new Map(preview?.items.map(item=>[item.rowId,synced.get(item.externalId)]));
   setMatches(current=>current.map(m=>{
    const row=byRow.get(m.rowId);
    return row?{...m,duplicateId:row.entryId,candidates:m.candidates.map(c=>c.id===row.entryId?{...c,status:row.status}:c)}:m;
   }));
   setChoices(current=>{
    const next={...current};
    for(const [id,row] of byRow)if(row&&next[id].action==='link')next[id]={...next[id],action:'skip',targetId:null};
    return next;
   });
   setChanges(current=>current.filter(item=>item!==batch));
   onImported();
  }
  setView('links');setSyncNote('已同步确认的阅读记录。');
 }
 async function commit(linksOnly=false){
  if(!preview)return;
  if(!rows.current)rows.current=preview.items.filter(i=>linksOnly?choices[i.rowId].action==='link':(!weRead||!existing.has(i.rowId))&&choices[i.rowId].action!=='skip')
   .map(candidate=>({candidate,choice:choices[candidate.rowId]}));
  const batch=rows.current;
  const result=await runShelfImport(batch,progress?.pending||null,shelfApi.importBatch,ctrl.current.signal,p=>{if(valid())setProgress(p);});
  if(!valid())return;
  if(!result.pending&&batch.length&&batch.every(r=>r.candidate.provider==='weread'&&r.choice.action==='link')){
   const linked=new Map(batch.map(r=>[r.candidate.rowId,r.choice.targetId]));
   setMatches(all=>all.map(m=>linked.has(m.rowId)?{...m,duplicateId:linked.get(m.rowId)!}:m));
   const next={...choices};
   for(const id of linked.keys())next[id]={...next[id],action:'skip',targetId:null};
   setChoices(next);
   setSyncNote('已关联 '+linked.size+' 本微信读书书目，本站资料和阅读记录未更改。');
   rows.current=null;
   setProgress(null);
  }else if(weRead&&!result.pending){
   setSyncNote('已导入 '+result.added+' 本新书。');
   setPreview({...preview,items:preview.items.filter(i=>choices[i.rowId].action!=='new')});
   setProgress(null);rows.current=null;
  }else setProgress(result);
  onImported();
 }
 return <Dialog label="添加与导入书籍" className="shelf-import-dialog" onClose={close}><h2>{weRead?'微信读书':'把书放到书架上'}</h2>
 {weRead&&<div className="weread-tabs" role="group" aria-label="微信读书导入步骤">
  {([['links','已有书籍',existing.size],['new','新书导入',fresh.length],['sync','阅读差异',differenceCount]] as const).map(([id,label,count])=>
   <button key={id} aria-pressed={view===id} disabled={busy||!!progress?.pending} onClick={()=>setView(id)}>{label}<span>{count}</span></button>)}
 </div>}
 {weRead&&view==='links'&&<WereadLinks preview={preview} matches={matches} choices={choices} setChoices={setChoices} busy={busy} progress={progress} onLink={()=>void run(()=>commit(true))}/>}
 {weRead&&view==='sync'&&!differenceCount&&<p>没有待确认的阅读差异。</p>}
 {weRead&&view==='new'&&!fresh.length&&<p>没有待导入的新书。</p>}
 {syncNote&&<p role="status">{syncNote}</p>}
 {preview&&view==='sync'&&changes.length>0&&<section className="weread-differences">
  <div>
   <p>仅关联书目无需确认同步。确认同步会更新下列书籍的阅读状态和微信时长。微信累计时长独立保存，不累加到本站计时。</p>
   <div className="weread-diff-list">{changes.flatMap(b=>b.rows).map(r=><article key={r.externalId}>
    <strong>{r.title}</strong>
    <span>{r.previousStatus===r.status?statusLabel[r.status]:statusLabel[r.previousStatus]+' → '+statusLabel[r.status]}</span>
    <span>微信时长 {clock(r.previousSeconds)}{r.seconds!==r.previousSeconds?' → '+clock(r.seconds):''}</span>
    <small>{r.linkOnConfirm&&!boundExternalIds.has(r.externalId)?'同步时关联':'已关联'}</small>
   </article>)}</div>
  </div>
  <div className="weread-diff-actions"><button className="button primary" disabled={busy||Boolean(progress?.pending)} onClick={()=>void run(confirmSync)}>确认同步以上差异</button>
  <button className="button" disabled={busy} onClick={()=>{setChanges([]);setView('links');setSyncNote('已保留本站阅读记录。');}}>保留原记录</button></div>
 </section>}
 {!preview?<><div className="import-tabs">{Object.entries({isbn:'ISBN 批量',epub:'EPUB',weread:'微信读书',...(more||tab==='file'||tab==='manual'?{file:'书单导入',manual:'手动添加'}:{})}).map(([v,l])=><button key={v} disabled={busy} aria-pressed={tab===v} onClick={()=>{setTab(v as typeof tab);setKey('');setError('');}}>{l}</button>)}{tab!=='file'&&tab!=='manual'&&<button disabled={busy} aria-expanded={more} onClick={()=>setMore(!more)}>{more?'收起':'更多方式'} {more?'⌃':'⌄'}</button>}</div>
 {tab==='isbn'&&<IsbnBatchImport onBusyChange={setBusy} onPreview={p=>run(()=>prepare(p))}/>}
 {tab==='epub'&&(formal?<><UploadEpub onUploaded={onImported}/><button className="text-button" onClick={close}>完成</button></>:<p className="small-copy">请先登录邮箱账户，再将 EPUB 保存到自己的书架。访客仍可在阅读时选择本地文件。</p>)}
 {tab==='manual'&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{const item=normalizeCandidate({...library,title,author,isbn,status},'manual',0);await prepare({items:[item],total:1,invalid:item.issues.length?1:0,detected:{ebooks:1,albums:0,articleCollection:false},warnings:[]});});}}><label className="field">书名<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="field">作者<input required maxLength={100} value={author} onChange={e=>setAuthor(e.target.value)}/></label><label className="field">ISBN（可选）<input value={isbn} onChange={e=>{setIsbn(e.target.value);setLibrary({});}}/></label><IsbnLookup isbn={isbn} disabled={busy} onApply={result=>{const m=applyOpenLibraryMetadata({...library,title,author,isbn:isbn||null,coverUrl:library.coverUrl||null,intro:null,sourceUrl:library.sourceUrl||null} as ShelfMetadata,result,false);setTitle(m.title);setAuthor(m.author);setIsbn(m.isbn||'');setLibrary({openLibraryCoverId:m.openLibraryCoverId,openLibraryEditionId:m.openLibraryEditionId,openLibraryWorkId:m.openLibraryWorkId,coverUrl:m.coverUrl,sourceUrl:m.sourceUrl});}}/><label className="field">阅读状态<select value={status} onChange={e=>setStatus(e.target.value as ShelfStatus)}>{Object.entries(statusLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><button className="button primary" disabled={busy}>预览书目</button></form>}
 {tab==='file'&&<><p>普通书单支持 UTF-8 CSV / JSON，分类回填支持 UTF-8 CSV。按实际书目数量自动分批处理。</p><a href="/templates/bookshelf.csv" download>下载 CSV 模板</a>
 <label className="field">导入方式<select disabled={busy} value={fileMode} onChange={e=>{setRefill(null);setFileMode(e.target.value);}}>
  <option value="auto">自动识别本站书目</option>
  <option value="category">只补分类（不新增书籍）</option>
  <option value="normal">普通书单导入（可新增书籍）</option>
 </select></label>
 <p>本站导出的书目默认只补分类。请只改 category 列，保留表头和原有行。空白和已有分类会跳过。</p><label className="field">书单文件<input type="file" aria-label="书单文件" accept=".csv,.json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>file(f));}}/></label>
 {refill&&<section aria-label="分类回填预览">
  <h3>只补分类</h3>
  <p>待处理 {remaining} 本 · 留空 {refill.blank} 本 · 已有分类 {refill.existing+outcome.existing} 本</p>
  {!!refill.errors.length&&<details open><summary>发现 {refill.errors.length} 条问题，已跳过问题行</summary>
   <div style={{maxHeight:'18vh',overflowY:'auto'}}>{refill.errors.map(e=><p key={e}>{e}</p>)}</div></details>}
  {!finished&&!!refill.changes.length&&<ol style={{maxHeight:'28vh',overflowY:'auto'}}>{refill.changes.map(c=><li key={c.id}>{c.title} → {c.category}</li>)}</ol>}
  {(busy||finished)&&<p role="status">已补全 {outcome.saved} 本 · 未确认 {outcome.failed.length} 本
   {outcome.waiting?' · 服务限流，约一分钟后自动继续':finished&&outcome.saved?'。请核对书库预览，按需更新公开快照。':''}</p>}
  {!!outcome.failed.length&&<details open><summary>未确认的书籍</summary>
   <div style={{maxHeight:'24vh',overflowY:'auto'}}>{outcome.failed.map((e,n)=><p key={n}>{e}</p>)}</div></details>}
  {!refill.changes.length?<p>没有需要补全的分类。</p>:
   (!finished||remaining>0||outcome.failed.length>0)&&<button className="button primary" disabled={busy} onClick={()=>void run(confirmRefill)}>{busy?'正在补全…':finished?'重新核对并重试剩余书籍':'确认只补分类'}</button>}
 </section>}</>}
 {tab==='weread'&&<><p>仅预览电子书。个人 Key 在请求后清空，不保存。请通过 HTTPS 提交，避免明文传输。</p><p><a href="https://weread.qq.com/r/weread-skills" target="_blank" rel="noopener noreferrer">在微信读书获取个人 Key ↗</a></p>{!formal&&<p className="import-warning">请先登录正式账户，再导入微信书架。</p>}{!enabled&&<p className="import-warning">管理员尚未开启微信导入，可以先使用文件或手工添加。</p>}<label className="field">个人 API Key<WereadKey className="import-key" value={key} onChange={e=>setKey(e.target.value)}/></label><button className="button primary" disabled={busy||!formal||!enabled||!/^wrk-\S+$/.test(key.trim())} onClick={()=>void run(weread)}>预览微信电子书</button></>}
 </>:(!weRead||view==='new'&&fresh.length>0)&&<ImportPreview rematch={rematch?()=>void run(()=>prepare(preview)):undefined} edit={item=>{
  const old=preview.items.find(row=>row.rowId===item.rowId);
  if(old&&(old.title!==item.title||old.author!==item.author||old.isbn!==item.isbn))setRematch(true);
  rows.current=null;setPreview({...preview,items:preview.items.map(row=>row.rowId===item.rowId?item:row)});}} preview={weRead?{...preview,items:fresh}:preview} matches={weRead?[]:matches} choices={choices} confirmed={confirmed} onChoicesChange={setChoices} onConfirmStatus={(ids,status)=>{const next={...choices},seen=new Set(confirmed);ids.forEach(id=>{next[id]={...next[id],status};seen.add(id);});setChoices(next);setConfirmed(seen);}} onCommit={()=>void run(()=>commit())} busy={busy} progress={progress}/>}
 {busy&&tab!=='isbn'&&<p role="status">正在处理书目…</p>}{error&&<p className="inline-error" role="alert">{error}</p>}
 </Dialog>;
}
