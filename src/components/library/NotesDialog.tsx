import {useEffect,useRef,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {NotePage,NoteTarget,ReadingNote} from '@/lib/library/models';
import css from './museum.module.css';
import Dialog from '../shared/Dialog';

const names={line:'个人划线',review:'想法与书评',popular:'热门划线'};
function NoteEditor({note,save,busy,linked}:{linked?:string;note:ReadingNote;save:(comment:string,shared:boolean)=>void;busy:boolean}){
 const [comment,set]=useState(note.comment);
 return <article>
  <small>{names[note.kind]} · {note.shared?'已选中':'私有'} {note.heat?note.heat+' 人划线':''}</small>
  {linked&&<blockquote>{linked}</blockquote>}
  {note.chapterTitle&&<p>{note.chapterTitle}</p>}<p>{note.text}</p>
  <textarea aria-label="补充心得" placeholder="补充心得" maxLength={500} value={comment} onChange={e=>set(e.target.value)}/>
  <details><summary>预览公开内容</summary>{note.text.length<=300?<><p>{note.text}</p><p>{comment}</p></>:<p>长文仅供自己阅读</p>}</details>
  <div><button className="button secondary"  disabled={busy} onClick={()=>save(comment,false)}>{note.shared?'撤回并保存':'私下保存'}</button>
   {note.text.length<=300?<button className="button" disabled={busy} onClick={()=>save(comment,true)}>确认有权分享并选中</button>:<small>长文仅供自己阅读</small>}</div>
 </article>;
}
export default function NotesDialog({close,refresh}:{close:()=>void;refresh:()=>void}){
 const [books,list]=useState<NoteTarget[]>([]),[entry,select]=useState(''),[page,show]=useState<NotePage>();
 const [key,secret]=useState(''),[term,query]=useState(''),[kind,filter]=useState(''),[busy,wait]=useState(false),[message,say]=useState('');
 const [pending,resume]=useState<NoteTarget[]>([]);
 const cancel=useRef<AbortController|null>(null);
 useEffect(()=>{
  let live=true;
  libraryApi.noteTargets().then(b=>{if(live){list(b);select(b[0]?.id||'');}}).catch(()=>say('读取书目失败，请重试。'));
  return ()=>{live=false;cancel.current?.abort();};
 },[]);
 useEffect(()=>{
  show(undefined);if(!entry)return;
  const c=new AbortController();
  libraryApi.notes(entry,undefined,c.signal).then(data=>{if(!c.signal.aborted)show(data);}).catch(()=>{if(!c.signal.aborted)say('读取失败，请重试。');});
  return ()=>c.abort();
 },[entry]);
 const current=books.find(b=>b.id===entry);
 async function run(mode:string,edit?:object,file?:File){
  if(busy||!current||!page)return;
  const c=new AbortController();cancel.current=c;wait(true);say('正在处理…');
  const apiKey=key.trim();secret('');
  let done=0,batch=[current];
  try{
   if(mode==='resume')batch=pending;
   if(mode==='all'){
    const ids=new Set((await libraryApi.notebooks(apiKey,c.signal)).books);
    batch=books.filter(b=>b.bookId&&ids.has(b.bookId));
   }
   if(file&&file.size>1500000)throw Error('SIZE');
   const payload=file?JSON.parse(await file.text()):undefined;
   if(payload?.bookId&&String(payload.bookId)!==current.bookId)throw Error('MISMATCH');
   if(mode==='all'&&batch.length>1){
    const active=batch.findIndex(b=>b.id===entry);
    if(active>0)batch.unshift(...batch.splice(active,1));
   }
   for(const book of batch){
    say('正在处理 '+(done+1)+' / '+batch.length+' · '+book.title);
    const revision=book.id===entry?page.revision:(await libraryApi.notes(book.id,undefined,c.signal)).revision;
    const result=await libraryApi.notes(book.id,{mode:mode==='resume'||mode==='all'?'sync':mode,revision,edit,payload,...(!edit&&!file?{apiKey}:{})},c.signal);
    if(book.id===entry)show(result);
    done++;
   }
   if(mode==='resume'||mode==='all')resume([]);
   say(done?'已保存 '+done+' 本。新摘记默认私有。':'没有匹配的微信读书笔记本。');
  }catch(e){
   if(mode==='resume'||(mode==='all'&&batch.length>1))resume(batch.slice(done));
   const reason:Record<string,string>={KEY_REJECTED:'密钥无效',UPSTREAM_RATE_LIMITED:'微信读书请求过于频繁',CONFLICT:'摘记已变化，请重新打开',DISABLED:'尚未启用微信读书',SIZE:'文件超过 1.5 MB',MISMATCH:'微信读书版本不匹配'};
   say('已完成 '+done+' 本。'+(c.signal.aborted?'已取消':reason[(e as Error).message]||'未完成，请检查数据或网络后重试'));
  }finally{wait(false);cancel.current=null;}
 }
 const lines=new Map(page?.notes.filter(n=>n.kind==='line'&&n.chapter&&n.range).map(n=>[n.chapter+'@'+n.range,n.text]));
 return <Dialog header={<h2>阅读摘记</h2>} label="阅读摘记" onClose={()=>{cancel.current?.abort();close();refresh();}}>
  <div className={css.notesEditor}><p>摘记默认私有。开启「公开所选摘记」后，选中的内容和补充心得将随书展示。</p>
  <select style={{maxWidth:'100%'}} aria-label="选择书籍" value={entry} disabled={busy} onChange={e=>{say('');select(e.target.value);}}>{books.map(b=><option key={b.id} value={b.id}>{b.title} {b.bookId?'· 微信读书 '+b.bookId:''}</option>)}</select>
  <details><summary>同步与导入</summary><p><input type="password" autoComplete="off" placeholder="微信读书 API Key（仅本次）" value={key} onChange={e=>secret(e.target.value)}/></p>
  {page?.started&&<p>微信读书起读于 {new Date(page.started*1000).toLocaleDateString()}</p>}
  {page?.finished&&<p>微信读书读完于 {new Date(page.finished*1000).toLocaleDateString()}</p>}
  <fieldset disabled={busy||!page}>
   <button className="button" disabled={!key||!current?.bookId} onClick={()=>run('sync')}>同步本书</button>
   <button className="button secondary" disabled={!key||!current?.bookId} onClick={()=>run('popular')}>获取热门划线</button>
   <button className="button secondary" disabled={!key} onClick={()=>run('all')}>同步已关联笔记本</button>
   {!!pending.length&&<button className="button secondary" disabled={!key} onClick={()=>run('resume')}>继续剩余 {pending.length} 本</button>}
   <p><label>导入所选书籍的摘记 JSON <input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];if(f)void run('import',undefined,f);e.target.value='';}}/></label></p>
  </fieldset></details>
  <p role="status">{message} {busy&&<button onClick={()=>cancel.current?.abort()}>取消</button>}</p>
  <div><select aria-label="摘记类型" value={kind} onChange={e=>filter(e.target.value)}><option value="">全部类型</option>{Object.entries(names).map(([k,n])=><option value={k} key={k}>{n}</option>)}</select>
  <input type="search" placeholder="搜索摘记" value={term} onChange={e=>query(e.target.value)}/></div>
  {page&&!page.notes.length&&<p>这本书暂无摘记，可展开上方「同步与导入」。</p>}
  {page?.notes.filter(n=>(!kind||kind===n.kind)&&(n.text+n.comment).includes(term)).map(n=><NoteEditor key={entry+n.id} note={n} linked={n.kind==='review'&&n.range&&n.chapter?lines.get(n.chapter+'@'+n.range):undefined} busy={busy} save={(comment,shared)=>run('edit',{id:n.id,comment,shared})}/>)}
 </div></Dialog>;
}
