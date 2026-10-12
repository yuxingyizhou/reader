'use client';
import {useRouter} from 'next/navigation';
import {useEffect,useRef,useState} from 'react';
import {booksApi,bookError} from '@/lib/books';
import type {ShelfBook,JournalEntry,JournalPage,Book} from '@/lib/types';
import {duration} from '@/lib/format';
import {textLength} from '@/lib/writing';
import Amber from './Amber';

function NoteText({note}:{note:string|null}){
 if(!note)return <p className="pending-note">本次未写笔记，可随时补充。</p>;
 if(textLength(note)<=50)return <p>{note}</p>;
 return <details className="legacy-note"><summary>查看以前的长笔记</summary><p>{note}</p></details>;
}
const emptyPage=():JournalPage=>({items:[],total:0,page:1,pages:1,pageSize:5});
function Pager({data,busy,className,onPage}:{data:JournalPage;busy:boolean;className:string;onPage:(page:number)=>void}){
 if(!data.total)return null;
 return <nav className={`record-pagination ${className}`} aria-label={className==='history-pagination'?'阅读记录分页':'一句话分页'}><button disabled={busy||data.page<=1} onClick={()=>onPage(data.page-1)}>上一页</button><span>第 {data.page} / {data.pages} 页 · 共 {data.total} 条</span><button disabled={busy||data.page>=data.pages} onClick={()=>onPage(data.page+1)}>下一页</button></nav>;
}

export default function JournalPanel({userId,initialBook,bookOnly=false,onRecordDeleted,onNavigate}:{userId:string;initialBook?:Book;bookOnly?:boolean;onRecordDeleted?:()=>void|Promise<unknown>;onNavigate?:(path:string)=>void}){
 const router=useRouter();
 const [shelf,setShelf]=useState<ShelfBook[]>([]),[history,setHistory]=useState<JournalPage>(emptyPage),[oneLines,setOneLines]=useState<JournalPage>(emptyPage);
 const entries=history.items,lines=oneLines.items;
 const [selected,setSelected]=useState<Book|null>(null),[edit,setEdit]=useState<JournalEntry|null>(null),[removing,setRemoving]=useState<string|null>(null);
 const [body,setBody]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [removingRecord,setRemovingRecord]=useState<string|null>(null);
 const epoch=useRef(0);
 async function load(book:Book|null=null,page=1,linePage=oneLines.page){
  const n=++epoch.current;setBusy(true);setError('');
  try{const [items,records,sentences]=await Promise.all([bookOnly?Promise.resolve([]):booksApi.shelf(),booksApi.historyPage(book?.id,page),bookOnly?Promise.resolve(emptyPage()):booksApi.oneLinesPage(linePage)]);
   if(epoch.current!==n)return;setShelf(items);setHistory(records);setOneLines(sentences);setSelected(book);
  }catch(e){if(epoch.current===n)setError(bookError(e));}finally{if(epoch.current===n)setBusy(false);}
 }
 useEffect(()=>{void load(initialBook||null);return()=>{epoch.current++;};},[userId,initialBook?.id,bookOnly]);
 async function save(){
  if(!edit||busy)return;const n=epoch.current;setBusy(true);setError('');
  try{await booksApi.note(edit.id,body);if(n!==epoch.current)return;sessionStorage.removeItem(`note:${userId}:${edit.id}`);setEdit(null);await load(selected,history.page);
  }catch(e){if(n===epoch.current)setError(bookError(e));}finally{if(n===epoch.current)setBusy(false);}
 }
 async function remove(id:string){
  if(busy)return;const n=epoch.current;setBusy(true);setError('');
  try{await booksApi.deleteNote(id);if(n!==epoch.current)return;sessionStorage.removeItem(`note:${userId}:${id}`);if(edit?.id===id){setEdit(null);setBody('');}setRemoving(null);await load(selected,history.page);
  }catch(e){if(n===epoch.current)setError(bookError(e));}finally{if(n===epoch.current)setBusy(false);}
 }
 async function removeRecord(id:string){
  if(busy)return;const n=epoch.current;setBusy(true);setError('');
  try{await booksApi.deleteRecord(id);if(n!==epoch.current)return;sessionStorage.removeItem(`note:${userId}:${id}`);if(edit?.id===id){setEdit(null);setBody('');}setRemovingRecord(null);setRemoving(null);await load(selected,history.page);await onRecordDeleted?.();}
  catch(e){if(n===epoch.current)setError(bookError(e));}finally{if(n===epoch.current)setBusy(false);}
 }
 function startEdit(entry:JournalEntry){setRemoving(null);setEdit(entry);setBody(sessionStorage.getItem(`note:${userId}:${entry.id}`)??entry.note??'');}
 function actions(entry:JournalEntry){return <div className="note-actions">
  <button className="text-button" disabled={busy} onClick={()=>startEdit(entry)}>{entry.note?'编辑私人笔记':'添加私人笔记'}</button>
  {entry.note&&(removing===entry.id?<span className="note-delete-confirm">只删除文字，保留阅读记录。<button disabled={busy} onClick={()=>void remove(entry.id)}>确认删除</button><button disabled={busy} onClick={()=>setRemoving(null)}>取消</button></span>:<button className="text-button" disabled={busy} onClick={()=>setRemoving(entry.id)}>删除一句话</button>)}
  {removingRecord===entry.id?<span className="note-delete-confirm" role="group" aria-label="删除阅读记录确认">永久删除这次记录与笔记，扣除时长并重新计算琥珀资格。<button disabled={busy} onClick={()=>void removeRecord(entry.id)}>确认删除记录</button><button disabled={busy} onClick={()=>setRemovingRecord(null)}>取消删除记录</button></span>:<button className="text-button" disabled={busy} onClick={()=>{setRemoving(null);setRemovingRecord(entry.id);}}>删除阅读记录</button>}
 </div>;}
 return <div className="journal-panel">
  {!bookOnly&&<><h3>一句话</h3><p className="small-copy">每次读完留下的一句话。只有你能看到，可以修改或删除。</p>
  <div className="one-line-list">{lines.map(entry=><article key={entry.id} className="one-line-entry"><div><strong>{entry.book?.title||'本次阅读'}</strong><time>{new Date(entry.startedAt).toLocaleDateString('zh-CN')}</time></div><NoteText note={entry.note}/>{actions(entry)}</article>)}</div>
  {!lines.length&&!busy&&<p className="empty-copy">还没有留下文字。阅读结束时可以写一句，也可以直接结束。</p>}
  <Pager data={oneLines} busy={busy} className="one-line-pagination" onPage={page=>void load(selected,history.page,page)}/>
  <h3>书籍与琥珀</h3><p className="small-copy">每本书累计阅读五小时，留下一枚琥珀。微信读书与本站时长取较大值；点击查看笔记或书籍详情。</p>
  <div className="amber-grid">{shelf.map(item=><Amber key={item.book.id} item={item} onOpen={()=>{if(!busy){if(item.shelfEntryId)(onNavigate||router.push)(`/bookshelf?entry=${encodeURIComponent(item.shelfEntryId)}`);else void load(item.book);}}}/>)}</div>
  {!shelf.length&&!busy&&<p className="empty-copy">选择一本真实的书开始阅读，它会出现在这里。</p>}</>}
  <div className="journal-heading"><h3>{selected?`《${selected.title}》的记录`:'每一次阅读'}</h3>{selected&&!bookOnly&&<button className="text-button" disabled={busy} onClick={()=>void load()}>查看全部</button>}</div>
  <p className="small-copy">单次实际阅读满 10 分钟才保存记录并计入累计时长；休息时间不计入。</p>
  {entries.map(entry=><article className="journal-entry" key={entry.id} data-visit-id={entry.id}><div><strong>{entry.book?.title||'未关联书籍'}</strong><time>{new Date(entry.startedAt).toLocaleString('zh-CN')} · {duration(entry.seconds)}</time></div><NoteText note={entry.note}/>{actions(entry)}</article>)}
  <Pager data={history} busy={busy} className="history-pagination" onPage={page=>void load(selected,page)}/>
  {edit&&<section className="note-editor"><h3>{edit.book?.title||'本次阅读'} · 一句话</h3><textarea aria-label="私人笔记" rows={3} value={body} onChange={e=>{setBody(e.target.value);sessionStorage.setItem(`note:${userId}:${edit.id}`,e.target.value);}}/><small>只有你自己可见 · {textLength(body)} / 50</small><button className="button primary" disabled={busy||!body.trim()||textLength(body.trim())>50} onClick={()=>void save()}>保存笔记</button><button className="text-button" disabled={busy} onClick={()=>setEdit(null)}>稍后再写</button></section>}
  {busy&&<p className="small-copy">正在读取书架…</p>}{error&&<p role="alert" className="inline-error">{error}</p>}
 </div>;
}
