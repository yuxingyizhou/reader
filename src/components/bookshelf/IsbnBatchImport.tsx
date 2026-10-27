"use client";
import {useEffect,useRef,useState} from 'react';
import {shelfApi} from '@/lib/bookshelf/api';
import {parseIsbnBatch,lookupIsbnBatch,ISBN_BATCH_LIMIT,type IsbnBatchResult} from '@/lib/bookshelf/isbn-batch';
import {isbnLookupError} from '@/lib/bookshelf/open-library';
import {normalizeCandidate} from '@/lib/bookshelf/normalize';
import type {ImportPreviewData,ShelfStatus} from '@/lib/bookshelf/types';
import {statusLabel,Cover} from './BookCard';
type Row=IsbnBatchResult&{state:'waiting'|'done';title:string;author:string;selected:boolean};
export default function IsbnBatchImport({onPreview,onBusyChange}:{onPreview:(preview:ImportPreviewData)=>Promise<void>;onBusyChange:(busy:boolean)=>void}){
 const [input,setInput]=useState(''),[rows,setRows]=useState<Row[]>([]),[status,setStatus]=useState<ShelfStatus>('want'),[busy,setBusy]=useState(false),[preparing,setPreparing]=useState(false),[error,setError]=useState(''),[duplicates,setDuplicates]=useState(0);
 const live=useRef(true),working=useRef(false),request=useRef<AbortController|null>(null);
 useEffect(()=>{live.current=true;return()=>{live.current=false;request.current?.abort();onBusyChange(false);};},[onBusyChange]);
 async function lookup(){
  if(working.current)return;let batch=rows;
  if(!batch.length){try{const parsed=parseIsbnBatch(input);if(parsed.invalid.length){setError('请修正无效 ISBN：'+parsed.invalid.slice(0,8).join('、'));return;}setDuplicates(parsed.duplicates);batch=parsed.isbns.map(isbn=>({isbn,result:null,error:null,state:'waiting',title:'',author:'',selected:false}));setRows(batch);}catch(e){setError(String(e).includes('TOO_MANY')?`每批最多 ${ISBN_BATCH_LIMIT} 本，请拆分后查询。`:'请先填写 ISBN。');return;}}
  working.current=true;setBusy(true);onBusyChange(true);setError('');const ctrl=new AbortController();request.current=ctrl;
  try{await lookupIsbnBatch(batch.filter(row=>row.state==='waiting'||row.error).map(row=>row.isbn),(isbn,signal)=>shelfApi.lookupIsbn(isbn,signal),ctrl.signal,next=>{if(live.current&&!ctrl.signal.aborted)setRows(old=>old.map(row=>row.isbn===next.isbn?{...row,...next,state:'done',title:next.result?.found?next.result.title:row.title,author:next.result?.found?next.result.author:row.author,selected:next.result?.found?Boolean(next.result.title&&next.result.author):row.selected}:row));});}
  finally{working.current=false;if(live.current){setBusy(false);onBusyChange(false);}}
 }
 function change(isbn:string,patch:Partial<Row>){setRows(old=>old.map(row=>row.isbn===isbn?{...row,...patch}:row));}
 const selected=rows.filter(row=>row.selected),incomplete=rows.some(row=>row.state==='waiting'||row.error),ready=selected.length>0&&selected.every(row=>row.title.trim()&&row.author.trim()),completed=rows.filter(row=>row.state==='done').length;
 async function preview(){if(working.current||!ready)return;working.current=true;setPreparing(true);setError('');try{const items=selected.map((row,index)=>normalizeCandidate({...row.result,title:row.title,author:row.author,isbn:row.isbn,status,externalId:'isbn:'+row.isbn},'manual',index));await onPreview({items,total:items.length,invalid:items.filter(row=>row.issues.length).length,detected:{ebooks:items.length,albums:0,articleCollection:false},warnings:selected.flatMap(row=>row.result?.found?row.result.warnings.map(warning=>'ISBN '+row.isbn+'：'+warning):[])});}catch{if(live.current)setError('预览暂时无法读取，查询结果仍在这里。');}finally{working.current=false;if(live.current)setPreparing(false);}}
 return <section className="isbn-batch" aria-label="ISBN 批量导入">
  <label className="field">批量 ISBN<textarea aria-label="批量 ISBN" rows={5} maxLength={12000} value={input} disabled={busy||preparing} placeholder="每行一个 ISBN，也可用逗号或空格分隔" onChange={e=>{setInput(e.target.value);setRows([]);setError('');setDuplicates(0);}}/></label>
  <div className="isbn-batch-query"><span>每批最多 {ISBN_BATCH_LIMIT} 本，重复号码自动合并。</span>{busy?<button type="button" className="button secondary" onClick={()=>request.current?.abort()}>暂停查询</button>:<button type="button" className="button secondary" disabled={preparing||!input.trim()||Boolean(rows.length&&!incomplete)} onClick={()=>void lookup()}>{rows.length?'重试未完成查询':'查询 ISBN 资料'}</button>}</div>
  {error&&<p className="inline-error" role="alert">{error}</p>}
  {rows.length>0&&<><div className="isbn-batch-status" role="status">已查询 {completed} / {rows.length} 本{duplicates>0?` · 已合并 ${duplicates} 条重复号码`:''}{busy?' · 正在查询…':''}</div>
   <ol className="isbn-batch-results">{rows.map(row=>{const found=row.result?.found?row.result:null;return <li key={row.isbn}>
    <div className="isbn-batch-result-heading"><label><input type="checkbox" aria-label={'导入 ISBN '+row.isbn} checked={row.selected} disabled={busy||preparing||row.state==='waiting'} onChange={e=>change(row.isbn,{selected:e.target.checked})}/>ISBN {row.isbn}</label><span>{row.state==='waiting'?'等待查询':row.error?isbnLookupError(new Error(row.error)):found?'已找到资料':'未收录，可手动填写'}</span></div>
    <div className="isbn-batch-book"><Cover item={{title:row.title,author:row.author,coverUrl:found?.coverUrl||null,openLibraryCoverId:found?.openLibraryCoverId||null}} size="M"/><div><label className="field">书名<input aria-label={'书名 '+row.isbn} value={row.title} maxLength={120} disabled={busy||preparing} onChange={e=>change(row.isbn,{title:e.target.value})}/></label><label className="field">作者<input aria-label={'作者 '+row.isbn} value={row.author} maxLength={100} disabled={busy||preparing} onChange={e=>change(row.isbn,{author:e.target.value})}/></label></div></div>
    {found&&found.warnings.length>0&&<ul className="isbn-batch-warnings">{found.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul>}
   </li>;})}</ol>
   <div className="isbn-batch-footer"><label>阅读状态<select aria-label="批量 ISBN 阅读状态" value={status} disabled={busy||preparing} onChange={e=>setStatus(e.target.value as ShelfStatus)}>{Object.entries(statusLabel).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><button type="button" className="button primary" disabled={busy||preparing||!ready} onClick={()=>void preview()}>{preparing?'正在检查重复书目…':`预览选中书目（${selected.length}）`}</button></div>
  </>}
 </section>;
}
