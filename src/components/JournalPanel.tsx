'use client';
import {useEffect,useRef,useState} from 'react';
import {booksApi,bookError} from '@/lib/books';
import type {ShelfBook,JournalEntry,Book} from '@/lib/types';
import {duration} from '@/lib/format';
import {textLength} from '@/lib/writing';
import Amber from './Amber';

function NoteText({note}:{note:string|null}){
 if(!note)return <p className="pending-note">本次未写笔记，可随时补充。</p>;
 if(textLength(note)<=50)return <p>{note}</p>;
 return <details className="legacy-note"><summary>查看以前的长笔记</summary><p>{note}</p></details>;
}

export default function JournalPanel({userId}:{userId:string}){
 const [shelf,setShelf]=useState<ShelfBook[]>([]),[entries,setEntries]=useState<JournalEntry[]>([]),[lines,setLines]=useState<JournalEntry[]>([]);
 const [selected,setSelected]=useState<Book|null>(null),[edit,setEdit]=useState<JournalEntry|null>(null),[removing,setRemoving]=useState<string|null>(null);
 const [body,setBody]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0),[more,setMore]=useState(false),[lineOffset,setLineOffset]=useState(0),[lineMore,setLineMore]=useState(false);
 const epoch=useRef(0);
 async function load(book:Book|null=null,skip=0){
  const n=++epoch.current;setBusy(true);setError('');
  try{const [items,history,oneLines]=await Promise.all([booksApi.shelf(),booksApi.history(book?.id,skip),booksApi.oneLines()]);
   if(epoch.current!==n)return;setShelf(items);setEntries(v=>skip?[...v,...history]:history);setLines(oneLines);setLineOffset(0);setLineMore(oneLines.length===30);setSelected(book);setOffset(skip);setMore(history.length===30);
  }catch(e){if(epoch.current===n)setError(bookError(e));}finally{if(epoch.current===n)setBusy(false);}
 }
 useEffect(()=>{void load();return()=>{epoch.current++;};},[userId]);
 async function moreLines(){const n=epoch.current;setBusy(true);try{const next=await booksApi.oneLines(lineOffset+30);if(n!==epoch.current)return;setLines(v=>[...v,...next]);setLineOffset(lineOffset+30);setLineMore(next.length===30);}catch(e){if(n===epoch.current)setError(bookError(e));}finally{if(n===epoch.current)setBusy(false);}}
 async function save(){
  if(!edit||busy)return;const n=epoch.current;setBusy(true);setError('');
  try{await booksApi.note(edit.id,body);if(n!==epoch.current)return;sessionStorage.removeItem(`note:${userId}:${edit.id}`);setEdit(null);await load(selected);
  }catch(e){if(n===epoch.current)setError(bookError(e));}finally{if(n===epoch.current)setBusy(false);}
 }
 async function remove(id:string){
  if(busy)return;const n=epoch.current;setBusy(true);setError('');
  try{await booksApi.deleteNote(id);if(n!==epoch.current)return;sessionStorage.removeItem(`note:${userId}:${id}`);if(edit?.id===id){setEdit(null);setBody('');}setRemoving(null);await load(selected);
  }catch(e){if(n===epoch.current)setError(bookError(e));}finally{if(n===epoch.current)setBusy(false);}
 }
 function startEdit(entry:JournalEntry){setRemoving(null);setEdit(entry);setBody(sessionStorage.getItem(`note:${userId}:${entry.id}`)??entry.note??'');}
 function actions(entry:JournalEntry){return <div className="note-actions">
  <button className="text-button" disabled={busy} onClick={()=>startEdit(entry)}>{entry.note?'编辑私人笔记':'添加私人笔记'}</button>
  {entry.note&&(removing===entry.id?<span className="note-delete-confirm">只删除文字，保留阅读记录。<button disabled={busy} onClick={()=>void remove(entry.id)}>确认删除</button><button disabled={busy} onClick={()=>setRemoving(null)}>取消</button></span>:<button className="text-button" disabled={busy} onClick={()=>setRemoving(entry.id)}>删除一句话</button>)}
 </div>;}
 return <div className="journal-panel">
  <h3>一句话</h3><p className="small-copy">每次读完留下的一句话。只有你能看到，可以修改或删除。</p>
  <div className="one-line-list">{lines.map(entry=><article key={entry.id} className="one-line-entry"><div><strong>{entry.book?.title||'本次阅读'}</strong><time>{new Date(entry.startedAt).toLocaleDateString('zh-CN')}</time></div><NoteText note={entry.note}/>{actions(entry)}</article>)}</div>
  {!lines.length&&!busy&&<p className="empty-copy">还没有留下文字。阅读结束时可以写一句，也可以直接结束。</p>}
  {lineMore&&<button className="button secondary" disabled={busy} onClick={()=>void moreLines()}>更早的一句话</button>}
  <h3>书籍与琥珀</h3><p className="small-copy">每本书累计阅读五小时，留下一枚琥珀。点击查看这本书的一句话。</p>
  <div className="amber-grid">{shelf.map(item=><Amber key={item.book.id} item={item} onOpen={()=>{if(!busy)void load(item.book);}}/>)}</div>
  {!shelf.length&&!busy&&<p className="empty-copy">选择一本真实的书开始阅读，它会出现在这里。</p>}
  <div className="journal-heading"><h3>{selected?`《${selected.title}》的记录`:'每一次阅读'}</h3>{selected&&<button className="text-button" disabled={busy} onClick={()=>void load()}>查看全部</button>}</div>
  {entries.map(entry=><article className="journal-entry" key={entry.id}><div><strong>{entry.book?.title||'未关联书籍'}</strong><time>{new Date(entry.startedAt).toLocaleString('zh-CN')} · {duration(entry.seconds)}</time></div><NoteText note={entry.note}/>{actions(entry)}</article>)}
  {more&&<button className="button secondary" disabled={busy} onClick={()=>void load(selected,offset+30)}>更早的记录</button>}
  {edit&&<section className="note-editor"><h3>{edit.book?.title||'本次阅读'} · 一句话</h3><textarea aria-label="私人笔记" rows={3} value={body} onChange={e=>{setBody(e.target.value);sessionStorage.setItem(`note:${userId}:${edit.id}`,e.target.value);}}/><small>只有你自己可见 · {textLength(body)} / 50</small><button className="button primary" disabled={busy||!body.trim()||textLength(body.trim())>50} onClick={()=>void save()}>保存笔记</button><button className="text-button" disabled={busy} onClick={()=>setEdit(null)}>稍后再写</button></section>}
  {busy&&<p className="small-copy">正在读取书架…</p>}{error&&<p role="alert" className="inline-error">{error}</p>}
 </div>;
}
