'use client';
import {useEffect,useRef,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {LibraryDetails} from '@/lib/library/models';
import {editableDetailsPatch} from '@/lib/library/detail-patch';
import BookRating from './BookRating';
export default function LibraryDetailsEditor({entryId,title,onChanged}:{entryId:string;title:string;onChanged:()=>void}){
 const [draft,setDraft]=useState<LibraryDetails|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false),[tagsText,setTagsText]=useState(''),[retry,setRetry]=useState(0);const live=useRef(true);
 useEffect(()=>{live.current=true;void libraryApi.details(entryId).then(v=>{if(live.current){setDraft(v);setTagsText(v.tags.join(', '));}}).catch(()=>{if(live.current)setError('阅读资料加载失败，请重试。');});return()=>{live.current=false;};},[entryId,retry]);
 if(!draft)return <p role="status">{error||'正在加载阅读资料…'}{error&&<button onClick={()=>{setError('');setRetry(v=>v+1);}}>重试</button>}</p>;
 function field(key:keyof LibraryDetails,value:unknown){setDraft(current=>current?{...current,[key]:value}:current);setSaved(false);}
 return <section><BookRating entryId={entryId} title={title} details={draft} onSaved={next=>{setDraft(current=>current?{...current,rating:next.rating,revision:next.revision,updatedAt:next.updatedAt}:next);onChanged();}}/><details className="library-details"><summary>分类与阅读日期</summary><form onSubmit={e=>{e.preventDefault();if(!draft||busy)return;setBusy(true);setError('');void libraryApi.updateDetails(entryId,editableDetailsPatch(draft,tagsText)).then(v=>{if(live.current){setDraft(v);setSaved(true);onChanged();}}).catch(e=>{if(live.current)setError(String(e).includes('CONFLICT')?'资料已在其他设备更新。保留了你的输入，请重新打开详情核对。':'保存失败，请检查日期、页数和评分后重试。');}).finally(()=>{if(live.current)setBusy(false);});}}>
 <div className="library-detail-fields">{([{key:'pages',label:'版本页数',min:1,max:100000},{key:'publicationYear',label:'出版年份',min:1,max:9999}] as const).map(f=><label className="field" key={f.key}>{f.label}<input type="number" min={f.min} max={f.max} step="1" value={draft[f.key]??''} onChange={e=>field(f.key,e.target.value?Number(e.target.value):null)}/></label>)}
 <label className="field">开始阅读<input type="date" value={draft.startedDate||''} onChange={e=>field('startedDate',e.target.value||null)}/></label><label className="field">完成阅读<input type="date" value={draft.completedDate||''} onChange={e=>field('completedDate',e.target.value||null)}/></label><label className="field">主分类<input maxLength={100} value={draft.category||''} onChange={e=>field('category',e.target.value||null)}/></label><label className="field">标签（逗号分隔）<input maxLength={1000} value={tagsText} onChange={e=>{setTagsText(e.target.value);setSaved(false);}}/></label></div><button className="button secondary" disabled={busy}>{busy?'正在保存…':'保存阅读资料'}</button>{saved&&<p role="status">已保存</p>}{error&&<p role="alert">{error}</p>}</form></details></section>;
}
