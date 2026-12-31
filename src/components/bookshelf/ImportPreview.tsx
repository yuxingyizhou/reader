'use client';
import {bookCategories} from '../../lib/bookshelf/categories';
import {useState} from 'react';
import type {ImportPreviewData,ImportMatch,ImportChoice,ImportProgress,ShelfStatus} from '@/lib/bookshelf/types';
import {statusLabel} from './BookCard';
type Props={rematch?:()=>void;edit?:(item:ImportPreviewData['items'][number])=>void;preview:ImportPreviewData;matches:ImportMatch[];choices:Record<string,ImportChoice>;confirmed:Set<string>;onChoicesChange:(next:Record<string,ImportChoice>)=>void;onConfirmStatus:(ids:string[],status:ShelfStatus)=>void;onCommit:()=>void;busy:boolean;progress:ImportProgress|null};
export default function ImportPreview({rematch,edit,preview,matches,choices,confirmed,onChoicesChange,onConfirmStatus,onCommit,busy,progress}:Props){
 const [page,setPage]=useState(1),[marked,setMarked]=useState<Set<string>>(new Set());
 const weRead=preview.items.some(i=>i.provider==='weread');
 const selected=preview.items.filter(i=>choices[i.rowId]?.action!=='skip'),eligible=selected.filter(i=>choices[i.rowId]?.action==='new'&&!i.issues.length);
 const markedRows=eligible.filter(i=>marked.has(i.rowId)),unconfirmed=eligible.filter(i=>!confirmed.has(i.rowId)).length;
 const visible=preview.items.slice((page-1)*50,page*50),pages=Math.max(1,Math.ceil(preview.items.length/50));
 const visibleEligible=visible.filter(i=>choices[i.rowId]?.action==='new'&&!i.issues.length),locked=busy||Boolean(progress);
 function mark(ids:string[],value:boolean){setMarked(previous=>{const next=new Set(previous);ids.forEach(id=>value?next.add(id):next.delete(id));return next;});}
 function change(id:string,patch:Partial<ImportChoice>){onChoicesChange({...choices,[id]:{...choices[id],...patch}});if(patch.action!=='new')mark([id],false);}
 function group(action:'new'|'skip',first=false){const next={...choices};preview.items.forEach((i,n)=>{if(!i.issues.length)next[i.rowId]={...next[i.rowId],action:first&&n>=500?'skip':action,targetId:null};});setMarked(new Set());onChoicesChange(next);}
 const invalid=selected.some(i=>i.issues.length||['update','link'].includes(choices[i.rowId]?.action)&&!choices[i.rowId].targetId);
 if(weRead){
  const pick=(ids:string[],include:boolean)=>{
   const next={...choices};
   for(const id of ids)next[id]={...next[id],action:include?'new':'skip',targetId:null};
   onChoicesChange(next);
  };
  const selectable=preview.items.filter(i=>!i.issues.length);
  return <section className="weread-new">
   {preview.warnings.map(w=><p key={w} className="import-warning">{w}</p>)}
   <div className="weread-pick">
    <label><input type="checkbox" checked={!!selected.length&&selected.length===selectable.length}
     disabled={locked||!selectable.length} onChange={e=>pick(selectable.map(i=>i.rowId),e.target.checked)}/> 全选</label>
    <strong>已选 {selected.length} 本 · {unconfirmed} 本待确认状态</strong>
    <label>批量设置 <select aria-label="批量修改阅读状态" value="" disabled={locked||!eligible.length}
     onChange={e=>onConfirmStatus(eligible.map(i=>i.rowId),e.target.value as ShelfStatus)}>
     <option value="" disabled>选择阅读状态</option>
     {Object.entries(statusLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}
    </select></label>
   </div>
   <div className="weread-link-list">{preview.items.map(i=><article key={i.rowId}>
    <label><input type="checkbox" checked={choices[i.rowId].action==='new'} disabled={locked||!!i.issues.length}
      onChange={e=>pick([i.rowId],e.target.checked)}/>
     <span>{i.title}<small>{i.author}{i.sourcePrivate?' · 仅本人可见':''}</small>
      {i.issues.map(issue=><small key={issue} className="import-warning">{issue}</small>)}</span>
    </label>
    <select aria-label={'导入状态 '+i.rowId} disabled={locked||choices[i.rowId].action!=='new'}
     value={confirmed.has(i.rowId)?choices[i.rowId].status:''} onChange={e=>onConfirmStatus([i.rowId],e.target.value as ShelfStatus)}>
     <option value="" disabled>待确认</option>
     {Object.entries(statusLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}
    </select>
   </article>)}</div>
   {selected.length>500&&<p role="alert">每次最多导入 500 本。</p>}
   {progress&&<p role="status">已确认 {progress.completed} / {progress.total} 本{progress.pending&&!busy?'，连接中断，请重试。':''}</p>}
   {rematch&&<button className="button secondary" disabled={busy} onClick={rematch}>书目已修改，重新匹配并重置导入选项</button>}
  <button className="button primary" disabled={busy||!!rematch||selected.length>500||!selected.length||invalid||!!unconfirmed}
    onClick={onCommit}>{progress?.pending?'确认上一批结果并继续':'确认导入新书（'+selected.length+' 本）'}</button>
  </section>;
 }
 return <>
  <h3>确认导入书目</h3>{(preview.detected.albums>0||preview.detected.articleCollection)&&<p>已跳过 {preview.detected.albums} 本有声书{preview.detected.articleCollection?'及文章收藏':''}。</p>}
  <p className="small-copy">已有阅读时间和笔记保留。{preview.items.some(item=>item.provider==='weread')?'外部进度不补记本站阅读时间。':''}</p>
  {preview.warnings.map(w=><p key={w} className="import-warning">{w}</p>)}

  <div className="import-controls"><button disabled={locked} onClick={()=>group('new')}>全部选为新增</button>{preview.items.length>500&&<button disabled={locked} onClick={()=>group('new',true)}>本次选择前 500 本</button>}<button disabled={locked} onClick={()=>group('skip')}>全部跳过</button></div>
  <div className="import-status-tools"><span role="status">状态编辑：已勾选 {markedRows.length} 本</span><button disabled={locked||!eligible.length} onClick={()=>setMarked(new Set(eligible.map(i=>i.rowId)))}>勾选全部新增</button><button disabled={locked||!markedRows.length} onClick={()=>setMarked(new Set())}>清空勾选</button>
   <label>统一修改为 <select aria-label="批量修改阅读状态" defaultValue="" disabled={locked||!markedRows.length} onChange={e=>{if(e.target.value)onConfirmStatus(markedRows.map(i=>i.rowId),e.target.value as ShelfStatus);e.target.value='';}}><option value="">请选择状态</option>{Object.entries(statusLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
  </div>
  <p className="small-copy">勾选用于修改新增书籍的阅读状态；更新或关联已有书籍时，保留原状态。</p>
  <p role="status">本次选择 {selected.length} / 500 本，未选择 {preview.items.length-selected.length} 本{unconfirmed?' · '+unconfirmed+' 本状态待确认':''}。{preview.invalid?' '+preview.invalid+' 条资料需修正，请重新导入。':''}</p>
  <div className="import-table-wrap"><table className="import-table"><thead><tr><th><input type="checkbox" aria-label="勾选本页新增书籍" disabled={locked||!visibleEligible.length} checked={Boolean(visibleEligible.length&&visibleEligible.every(i=>marked.has(i.rowId)))} onChange={e=>mark(visibleEligible.map(i=>i.rowId),e.target.checked)}/></th><th>书名 / 作者</th><th>操作</th><th>阅读状态</th><th>已有匹配</th></tr></thead><tbody>{visible.map(i=>{
   const choice=choices[i.rowId],match=matches.find(m=>m.rowId===i.rowId),targets=match?.candidates||[],target=targets.find(t=>t.id===choice.targetId),editable=choice.action==='new'&&!i.issues.length;
   return <tr key={i.rowId}><td><input type="checkbox" aria-label={'修改状态 '+i.rowId} checked={editable&&marked.has(i.rowId)} disabled={locked||!editable} onChange={e=>mark([i.rowId],e.target.checked)}/></td>
    <td>{i.title}<small>{i.author}</small>
    {edit&&!weRead&&!i.issues.length&&<details><summary>核对书目</summary>
     <fieldset disabled={locked}>
      {(['title','author','isbn','coverUrl','intro'] as const).map((key,k)=><label key={key} className="field">{['书名','作者','ISBN','封面链接','简介'][k]}
       <textarea rows={key==='intro'?5:1} value={i[key]??''} onChange={e=>edit({...i,[key]:e.target.value||(['title','author'].includes(key)?'':null)})}/></label>)}
      <label className="field">分类<select value={i.libraryDetails?.category||''} onChange={e=>edit({...i,libraryDetails:{...i.libraryDetails,category:e.target.value||null}})}><option value="">未分类</option>{bookCategories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label className="field">标签<input defaultValue={i.libraryDetails?.tags?.join('，')} onChange={e=>edit({...i,libraryDetails:{...i.libraryDetails,tags:[...new Set(e.target.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean))]}})}/></label>
     </fieldset></details>}{i.sourcePrivate&&<small>微信私密来源 · 仅本人可见</small>}{i.externalProgress!==null&&<small>微信进度 {i.externalProgress}%</small>}{i.libraryDetails&&<small>阅读资料：{Object.entries(i.libraryDetails).map(([key,value])=>`${({rating:'评分',pages:'页数',publicationYear:'出版年',completedDate:'完成日期',startedDate:'开始日期',category:'分类',tags:'标签'} as Record<string,string>)[key]} ${Array.isArray(value)?value.join('、'):value??'清空'}`).join(' · ')}{choice.action==='update'?'（将覆盖以上字段；其他字段保留）':choice.action==='link'?'（只关联来源，不更新资料）':''}</small>}{i.issues.map(issue=><small key={issue} className="import-warning">{issue}</small>)}</td>
    <td><select aria-label={'导入操作 '+i.rowId} disabled={locked||Boolean(i.issues.length)} value={choice.action} onChange={e=>change(i.rowId,{action:e.target.value as ImportChoice['action'],targetId:['update','link'].includes(e.target.value)?match?.duplicateId||null:null})}><option value="new">新增独立条目</option><option value="skip">跳过</option>{targets.length>0&&<><option value="update">更新已有资料</option><option value="link">只关联来源</option></>}</select></td>
    <td>{choice.action==='skip'?<span>保留原状态</span>:['update','link'].includes(choice.action)?<span>{target?statusLabel[target.status]:'保留原状态'}</span>:<select aria-label={'导入状态 '+i.rowId} disabled={locked||!editable} value={confirmed.has(i.rowId)?choice.status:''} onChange={e=>onConfirmStatus([i.rowId],e.target.value as ShelfStatus)}><option value="" disabled>待确认</option>{Object.entries(statusLabel).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select>}</td>
    <td>{targets.length?<><small>{match?.duplicateId?'来源已导入，默认跳过':'可能是同一本书，请自行选择'}</small>{['update','link'].includes(choice.action)&&<select aria-label={'关联条目 '+i.rowId} value={choice.targetId||''} disabled={locked} onChange={e=>change(i.rowId,{targetId:e.target.value||null})}><option value="">请选择条目 / 版本</option>{targets.map(t=><option key={t.id} value={t.id}>{t.title} · {t.isbn||'无 ISBN'} · {statusLabel[t.status]}</option>)}</select>}</>:<small>未找到已有条目</small>}</td>
   </tr>;
  })}</tbody></table></div>
  {pages>1&&<nav className="shelf-pagination" aria-label="导入预览分页"><button disabled={busy||page===1} onClick={()=>setPage(page-1)}>上一页</button><span>预览 {page} / {pages} 页 · 每页 50 条</span><button disabled={busy||page===pages} onClick={()=>setPage(page+1)}>下一页</button></nav>}
  {progress&&<p className="import-progress" role="status">已确认 {progress.completed} / {progress.total} 条。新增 {progress.added}，更新 {progress.updated}，跳过 / 关联 {progress.skipped}。{progress.pending?'\n连接中断，使用同一批请求确认结果后继续。':progress.completed===progress.total?'\n导入已完成。':''}</p>}
  {rematch&&<button className="button secondary" disabled={busy} onClick={rematch}>书目已修改，重新匹配并重置导入选项</button>}
  <button className="button primary" disabled={busy||!!rematch||selected.length>500||!selected.length||invalid||Boolean(unconfirmed)||Boolean(progress&&!progress.pending&&progress.completed===progress.total)} onClick={onCommit}>{busy?'正在处理…':progress?.pending?'确认上一批结果并继续':'确认并导入'}</button>
 </>;
}
