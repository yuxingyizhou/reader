'use client';
import {useEffect,useRef,useState} from 'react';
import {planWereadBatches} from '@/lib/weread/client';
import type {WereadSyncPreview} from '@/lib/weread/types';
import {apiFetch,getSession,subscribeIdentity} from '@/lib/auth-client';
import {shelfApi,shelfError} from '@/lib/bookshelf/api';
import {normalizeCandidate} from '@/lib/bookshelf/normalize';
import {parseShelfFile,FILE_LIMIT} from '@/lib/bookshelf/files';
import {runShelfImport} from '@/lib/bookshelf/import-runner';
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
 const [tab,setTab]=useState<'manual'|'isbn'|'epub'|'file'|'weread'>('manual'),[key,setKey]=useState(''),[title,setTitle]=useState(''),[author,setAuthor]=useState(''),[isbn,setIsbn]=useState(''),[status,setStatus]=useState<ShelfStatus>('want');
 const [preview,setPreview]=useState<ImportPreviewData|null>(null),[choices,setChoices]=useState<Record<string,ImportChoice>>({}),[matches,setMatches]=useState<ImportMatch[]>([]),[confirmed,setConfirmed]=useState<Set<string>>(new Set()),[progress,setProgress]=useState<ImportProgress|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[enabled,setEnabled]=useState(false),[formal,setFormal]=useState(false);
 const live=useRef(true),ctrl=useRef(new AbortController()),rows=useRef<ImportBatchRow[]|null>(null);
 const [changes,setChanges]=useState<WereadSyncPreview[]>([]),[syncNote,setSyncNote]=useState('');
 const valid=()=>live.current&&!ctrl.current.signal.aborted;
 useEffect(()=>{live.current=true;ctrl.current=new AbortController();const captured=ctrl.current;void fetch('/api/bookshelf/config',{cache:'no-store',signal:captured.signal}).then(r=>r.json() as Promise<{wereadImportEnabled?:boolean}>).then(d=>{if(valid()&&!captured.signal.aborted)setEnabled(d.wereadImportEnabled===true);}).catch(()=>{});void getSession().then(session=>{if(valid()&&!captured.signal.aborted)setFormal(Boolean(session?.user.id===userId&&!session.user.isAnonymous));});const sub=subscribeIdentity(s=>{if(s?.user.id!==userId){ctrl.current.abort();live.current=false;setKey('');setPreview(null);setMatches([]);setChoices({});rows.current=null;onClose();}});
  return()=>{live.current=false;ctrl.current.abort();rows.current=null;sub();};},[userId]);
 function close(){ctrl.current.abort();live.current=false;setKey('');setPreview(null);setChoices({});setMatches([]);rows.current=null;onClose();}
 async function prepare(p:ImportPreviewData,secret?:string){const all:ImportMatch[]=[];for(let i=0;i<p.items.length;i+=500){if(!valid())return;const validRows=p.items.slice(i,i+500).filter(x=>!x.issues.length);if(validRows.length)all.push(...await shelfApi.match(validRows));}if(!valid())return;
  const next:Record<string,ImportChoice>={};for(const i of p.items){const m=all.find(x=>x.rowId===i.rowId);next[i.rowId]={rowId:i.rowId,action:i.issues.length||m?.duplicateId||(i.provider==='weread'&&m?.candidates.length)||p.items.length>500?'skip':'new',status:i.status||'want',targetId:null};}
  if(secret){
   const targets=p.items.flatMap(i=>{
    const match=all.find(m=>m.rowId===i.rowId);
    const entryId=match?.duplicateId||(match?.candidates.length===1?match.candidates[0].id:null);
    return entryId&&!i.issues.length?[{entryId,externalId:i.externalId}]:[];
   });
   const batches:WereadSyncPreview[]=[];
   let failed=Math.max(0,targets.length-500),checked=0;
   for(const group of planWereadBatches(targets.slice(0,500))){
    if(!valid())return;
    setSyncNote('正在核对微信阅读记录 '+checked+' / '+targets.length);
    try{
     const {preview}=await apiFetch<{preview:WereadSyncPreview}>('/api/bookshelf/weread/sync/preview',{method:'POST',signal:ctrl.current.signal,body:JSON.stringify({apiKey:secret,externalIds:group.map(t=>t.externalId),importTargets:group.map(t=>t.entryId)})});
     if(preview.rows.length)batches.push(preview);
     failed+=preview.failed.length;
     checked+=group.length;
    }catch{failed=targets.length-checked+failed-Math.max(0,targets.length-500);break;}
   }
   if(!valid())return;
   setChanges(batches);
   setSyncNote(failed?failed+' 本未能核对，已保留原记录。请稍后重新预览。':targets.length&&!batches.length?'已有书籍的状态和微信时长均无变化。':'');
  }
  setPreview(p);setMatches(all);setChoices(next);setConfirmed(new Set(p.items.filter(x=>x.status).map(x=>x.rowId)));setProgress(null);rows.current=null;
 }
 function explain(e:unknown){const s=String(e);if(s.includes('FILE_TOO_LARGE'))return '文件超过 2 MB，请拆分后导入。';if(s.includes('TOO_MANY_ITEMS'))return '文件最多 500 本，请拆分；没有截断书目。';if(/INVALID_CSV|INVALID_JSON|UNKNOWN_FIELD|EMPTY_FILE/.test(s))return '文件内容或列格式不正确，请按模板填写 CSV 或 JSON。';return shelfError(e);}
 async function run(f:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await f();}catch(e){if(valid())setError(explain(e));}finally{if(valid())setBusy(false);}}
 async function file(f:File){if(f.size>FILE_LIMIT)throw Error('FILE_TOO_LARGE');const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());if(!valid())return;await prepare(parseShelfFile(text,f.name.toLowerCase().endsWith('.json')?'json':'csv'));}
 async function weread(){let secret=key.trim();setKey('');try{const session=await getSession();if(!session||session.user.id!==userId||!valid())return;
  const r=await fetch('/api/bookshelf/weread/preview',{method:'POST',credentials:'same-origin',cache:'no-store',signal:ctrl.current.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:secret})});const d=await r.json() as {error?:{message:string};preview:ImportPreviewData};if(!valid())return;if(!r.ok){setError(d.error?.message||'微信书架暂时不可用。');return;}await prepare(d.preview,secret);
 }finally{secret='';if(valid())setKey('');}}
 async function confirmSync(){
  for(const batch of changes){
   if(!valid())return;
   try{await apiFetch('/api/bookshelf/weread/sync/commit',{method:'POST',body:JSON.stringify({token:batch.token}),signal:ctrl.current.signal});}
   catch{setError('同步未完成。已确认的批次会保留，请重新预览剩余差异。');return;}
   if(!valid())return;
   setChanges(current=>current.filter(item=>item!==batch));
   onImported();
  }
  setSyncNote('已同步确认的阅读记录。');
 }
 async function commit(){if(!preview)return;if(!rows.current)rows.current=preview.items.filter(i=>choices[i.rowId].action!=='skip').map(candidate=>({candidate,choice:choices[candidate.rowId]}));const result=await runShelfImport(rows.current,progress?.pending||null,shelfApi.importBatch,ctrl.current.signal,p=>{if(valid())setProgress(p);});if(valid()){setProgress(result);onImported();}}
 return <Dialog label="添加与导入书籍" className="shelf-import-dialog" onClose={close}><h2>把书放到书架上</h2>{syncNote&&<p role="status">{syncNote}</p>}
 {preview&&changes.length>0&&<section className="import-status-tools">
  <details open style={{width:'100%'}}>
   <summary>已有书籍 · {changes.flatMap(b=>b.rows).length} 条阅读记录有差异</summary>
   <p>仅在下方确认后关联来源并同步。微信累计时长独立保存，不累加到本站计时。</p>
   <div style={{maxHeight:220,overflow:'auto'}}>{changes.flatMap(b=>b.rows).map(r=><p key={r.externalId}>
    <strong>{r.title}</strong>　{statusLabel[r.previousStatus]} → {statusLabel[r.status]}　微信时长 {clock(r.previousSeconds)} → {clock(r.seconds)} {r.linkOnConfirm?' · 将关联微信来源':''}
   </p>)}</div>
  </details>
  <button className="button primary" disabled={busy} onClick={()=>void run(confirmSync)}>确认同步以上差异</button>
  <button disabled={busy} onClick={()=>setChanges([])}>保留原记录</button>
 </section>}
 {!preview?<><div className="import-tabs">{Object.entries({manual:'手动添加',isbn:'ISBN 批量',epub:'EPUB',file:'书单导入',weread:'微信读书'}).map(([v,l])=><button key={v} disabled={busy} aria-pressed={tab===v} onClick={()=>{setTab(v as typeof tab);setKey('');setError('');}}>{l}</button>)}</div>
 {tab==='isbn'&&<IsbnBatchImport onBusyChange={setBusy} onPreview={p=>run(()=>prepare(p))}/>}
 {tab==='epub'&&(formal?<><UploadEpub onUploaded={onImported}/><button className="text-button" onClick={close}>完成</button></>:<p className="small-copy">请先登录邮箱账户，再将 EPUB 保存到自己的书架。访客仍可在阅读时选择本地文件。</p>)}
 {tab==='manual'&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{const item=normalizeCandidate({...library,title,author,isbn,status},'manual',0);await prepare({items:[item],total:1,invalid:item.issues.length?1:0,detected:{ebooks:1,albums:0,articleCollection:false},warnings:[]});});}}><label className="field">书名<input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="field">作者<input required maxLength={100} value={author} onChange={e=>setAuthor(e.target.value)}/></label><label className="field">ISBN（可选）<input value={isbn} onChange={e=>{setIsbn(e.target.value);setLibrary({});}}/></label><IsbnLookup isbn={isbn} disabled={busy} onApply={result=>{const m=applyOpenLibraryMetadata({...library,title,author,isbn:isbn||null,coverUrl:library.coverUrl||null,intro:null,sourceUrl:library.sourceUrl||null} as ShelfMetadata,result,false);setTitle(m.title);setAuthor(m.author);setIsbn(m.isbn||'');setLibrary({openLibraryCoverId:m.openLibraryCoverId,openLibraryEditionId:m.openLibraryEditionId,openLibraryWorkId:m.openLibraryWorkId,coverUrl:m.coverUrl,sourceUrl:m.sourceUrl});}}/><label className="field">阅读状态<select value={status} onChange={e=>setStatus(e.target.value as ShelfStatus)}>{Object.entries(statusLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><button className="button primary" disabled={busy}>预览书目</button></form>}
 {tab==='file'&&<><p>UTF-8 CSV / JSON，最多 2 MB、500 本。支持 Goodreads 导出列。</p><a href="/templates/bookshelf.csv" download>下载 CSV 模板</a><label className="field">书单文件<input type="file" aria-label="书单文件" accept=".csv,.json" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>file(f));}}/></label></>}
 {tab==='weread'&&<><p>仅预览电子书。个人 Key 在请求后清空，不保存。请通过 HTTPS 提交，避免明文传输。</p><p><a href="https://weread.qq.com/r/weread-skills" target="_blank" rel="noopener noreferrer">在微信读书获取个人 Key ↗</a></p>{!formal&&<p className="import-warning">请先登录正式账户，再导入微信书架。</p>}{!enabled&&<p className="import-warning">管理员尚未开启微信导入，可以先使用文件或手工添加。</p>}<label className="field">个人 API Key<input className="import-key" type="password" autoComplete="off" spellCheck={false} maxLength={1024} value={key} onChange={e=>setKey(e.target.value)}/></label><button className="button primary" disabled={busy||!formal||!enabled||!/^wrk-\S+$/.test(key.trim())} onClick={()=>void run(weread)}>预览微信电子书</button></>}
 </>:<ImportPreview preview={preview} matches={matches} choices={choices} confirmed={confirmed} onChoicesChange={setChoices} onConfirmStatus={(ids,status)=>{const next={...choices},seen=new Set(confirmed);ids.forEach(id=>{next[id]={...next[id],status};seen.add(id);});setChoices(next);setConfirmed(seen);}} onCommit={()=>void run(commit)} busy={busy} progress={progress}/>}
 {busy&&tab!=='isbn'&&<p role="status">正在处理书目…</p>}{error&&<p className="inline-error" role="alert">{error}</p>}
 </Dialog>;
}
