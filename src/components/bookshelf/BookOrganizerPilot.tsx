'use client';
import {useEffect,useRef,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {OrganizerBookSummary,OrganizerPilotResult,OrganizerProposal,PilotGroup} from '@/lib/library/book-organizer';
import {groupNames,groups,organizerMessage,sampleSizes} from './book-organizer-copy';

type Sample={book:OrganizerBookSummary;group:PilotGroup;translation:boolean;preview?:OrganizerProposal;confirmed?:'correct'|'incorrect';error?:string};

export default function BookOrganizerPilot({onVerified,onRunning}:{onVerified:(result:OrganizerPilotResult)=>void;onRunning:(value:boolean)=>void}){
 const [samples,setSamples]=useState<Sample[]>([]),[group,setGroup]=useState<PilotGroup>('isbn');
 const [query,setQuery]=useState(''),[page,setPage]=useState(1),[books,setBooks]=useState<OrganizerBookSummary[]>([]),[total,setTotal]=useState(0);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<OrganizerPilotResult|null>(null);
 const stop=useRef(false);
 useEffect(()=>{
  const abort=new AbortController();
  const timeout=setTimeout(()=>{
   setLoading(true);
   void libraryApi.organizerBooks(query,page,abort.signal).then(value=>{
    setBooks(value.rows);setTotal(value.total);
   }).catch(cause=>{if(!abort.signal.aborted)setError(organizerMessage(cause));})
    .finally(()=>{if(!abort.signal.aborted)setLoading(false);});
  },200);
  return ()=>{abort.abort();clearTimeout(timeout);};
 },[query,page]);
 const count=(value:PilotGroup)=>samples.filter(sample=>sample.group===value).length;
 const sampled=groups.every(value=>count(value)===sampleSizes[value])&&samples.filter(sample=>sample.translation).length>=4;
 const resolved=sampled&&samples.every(sample=>sample.preview?.pilotToken&&(sample.preview.status==='needs_review'||sample.confirmed));
 function patch(id:string,change:Partial<Sample>){
  setSamples(current=>current.map(sample=>sample.book.id===id?{...sample,...change}:sample));
 }
 async function preview(){
  setBusy(true);onRunning(true);setError('');stop.current=false;
  try{
   for(const sample of samples){
    if(stop.current)break;
    if(sample.preview)continue;
    try{
     const value=await libraryApi.generateBookProposal({entryId:sample.book.id,pilotGroup:sample.group,chineseTranslation:sample.translation});
     patch(sample.book.id,{preview:value,error:undefined});
    }catch(cause){patch(sample.book.id,{error:organizerMessage(cause)});}
   }
  }finally{setBusy(false);onRunning(false);}
 }
 async function verify(){
  if(!resolved)return;
  setBusy(true);onRunning(true);setError('');
  try{
   const report=await libraryApi.organizerPilot(samples.map(sample=>({
    token:sample.preview!.pilotToken!,decision:sample.preview!.status==='matched'?sample.confirmed!:'not_matched'
   })));
   setResult(report);onVerified(report);
  }catch(cause){setError(organizerMessage(cause));}
  finally{setBusy(false);onRunning(false);}
 }
 function download(){
  const report=samples.map(sample=>{
   const preview=sample.preview;
   return {书名:sample.book.title,作者:sample.book.author,ISBN:sample.book.isbn,样本分组:groupNames[sample.group],中文译本:sample.translation,
    核对结果:sample.confirmed||null,版本:preview?.edition,候选版本:preview?.candidates,内容事实:preview?.facts,来源:preview?.sources,
    简介:preview?.intro,主类:preview?.category?.label,主题:preview?.tags.map(tag=>tag.label),版本结论:preview?.status,
    留空原因:[preview?.reason,preview?.introReason,preview?.classificationReason].filter(Boolean).map(organizerMessage),请求失败:sample.error};
  });
  const href=URL.createObjectURL(new Blob([JSON.stringify({验收结果:result,书目:report},null,2)],{type:'application/json'}));
  const anchor=document.createElement('a');anchor.href=href;anchor.download='Reader-书目补全试跑.json';anchor.click();
  setTimeout(()=>URL.revokeObjectURL(href),1000);
 }
 return <section className="organizer-panel" aria-label="30 本试跑">
  <h3>30 本试跑</h3>
  <p>{groups.map(value=>groupNames[value]+' '+count(value)+'/'+sampleSizes[value]).join(' · ')} · 中文译本 {samples.filter(sample=>sample.translation).length}/4</p>
  <div className="organizer-controls">
   <label className="field">查找书架里的书<input value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}} disabled={busy}/></label>
   <label className="field">加入样本组<select value={group} disabled={busy} onChange={event=>setGroup(event.target.value as PilotGroup)}>
    {groups.map(value=><option key={value} value={value}>{groupNames[value]}</option>)}</select></label>
  </div>
  <ul className="organizer-list organizer-scroll" tabIndex={0} aria-label="可选书目">
   {books.map(book=>{
    const added=samples.some(sample=>sample.book.id===book.id);
    const fits=group==='isbn'?!!book.isbn:group==='review'||(!book.isbn&&!!book.author);
    return <li key={book.id}><span><strong>{book.title}</strong><small>{[book.author,book.isbn].filter(Boolean).join(' · ')}</small></span>
     <button type="button" className="button secondary" disabled={busy||added||!fits||count(group)>=sampleSizes[group]}
      onClick={()=>{setResult(null);setSamples(current=>[...current,{book,group,translation:false}]);}}>{added?'已选':'加入'}</button></li>;
   })}
  </ul>
  {!loading&&!books.length&&<p>没有找到匹配的书。</p>}
  {total>30&&<div className="shelf-actions">
   <button type="button" className="button secondary" disabled={busy||page<=1} onClick={()=>setPage(value=>value-1)}>上一页</button>
   <span>{page} / {Math.ceil(total/30)}</span>
   <button type="button" className="button secondary" disabled={busy||page*30>=total} onClick={()=>setPage(value=>value+1)}>下一页</button>
  </div>}
  <div className="shelf-actions">
   <button type="button" className="button primary" disabled={!sampled||busy||samples.every(sample=>sample.preview)} onClick={()=>void preview()}>试跑 · 只预览</button>
   {busy&&<button type="button" className="button secondary" onClick={()=>{stop.current=true;}}>暂停后续查询</button>}
   <button type="button" className="button secondary" disabled={busy||!resolved} onClick={()=>void verify()}>提交人工核对</button>
   <button type="button" className="quiet-link" disabled={busy||!samples.some(sample=>sample.preview)} onClick={download}>下载报告</button>
  </div>
  {sampled&&<p role="status">已预览 {samples.filter(sample=>sample.preview).length}/30 本</p>}
  {error&&<p role="alert">{error}</p>}
  {result&&<p role="status">正确 {result.correct} 本，错配 {result.incorrect} 本，可公开简介 {result.publicIntro}/30。本轮{result.qualified?'达到':'未达到'}自动补齐门槛。</p>}
  <ul className="organizer-list">
   {samples.map(sample=><li key={sample.book.id} className="organizer-sample">
    <span><strong>{sample.book.title}</strong><small>{groupNames[sample.group]} · {sample.book.author}</small></span>
    {sample.group==='isbn'&&<label><input type="checkbox" disabled={busy} checked={sample.translation}
     onChange={event=>{setResult(null);patch(sample.book.id,{translation:event.target.checked,preview:undefined,confirmed:undefined});}}/> 中文译本</label>}
    <button type="button" className="quiet-link" disabled={busy} onClick={()=>{setResult(null);setSamples(current=>current.filter(value=>value!==sample));}}>移除</button>
    {sample.error&&<p role="alert">{sample.error}</p>}
    {sample.preview?.edition&&<div className="organizer-sample-evidence">
     <a href={sample.preview.edition.url} target="_blank" rel="noreferrer">{sample.preview.edition.title} · {sample.preview.edition.id}</a>
     <small>{[...sample.preview.edition.authors,...sample.preview.edition.publishers,...sample.preview.edition.isbns].join(' · ')}</small>
     <label className="field">版本核对<select disabled={busy} value={sample.confirmed||''}
      onChange={event=>{setResult(null);patch(sample.book.id,{confirmed:(event.target.value||undefined) as Sample['confirmed']});}}>
      <option value="">请选择</option><option value="correct">正确</option><option value="incorrect">错配</option>
     </select></label>
    </div>}
    {sample.preview?.reason&&<p>{organizerMessage(sample.preview.reason)}</p>}
   </li>)}
  </ul>
 </section>;
}
