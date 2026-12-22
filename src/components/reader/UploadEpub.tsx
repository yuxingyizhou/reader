'use client';
import {Upload} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {shelfApi} from '@/lib/bookshelf/api';
import type {ShelfItem} from '@/lib/bookshelf/types';
import {canonicalIsbn} from '@/lib/bookshelf/normalize';
import {identityVersion,subscribeIdentityInvalidation} from '@/lib/auth-client';
import {inspectEpub,uploadEpub,sharedError} from '@/lib/reader/shared-api';
import type {EpubMetadata} from '@/lib/reader/epub-metadata';
import type {Book} from '@/lib/types';

export default function UploadEpub({compact=false,book,entry,onUploaded}:{compact?:boolean;book?:Book;entry?:ShelfItem;onUploaded:()=>void}){
 const [file,setFile]=useState<File|null>(null),[title,setTitle]=useState(''),[author,setAuthor]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [metadata,setMetadata]=useState<EpubMetadata|null>(null),[coverUrl,setCoverUrl]=useState('');
 const controller=useRef<AbortController|null>(null),generation=useRef(0),prepared=useRef<{book:Book;entryId?:string}|null>(null);
 useEffect(()=>{
  const cover=metadata?.cover;
  if(!cover){setCoverUrl('');return;}
  const url=URL.createObjectURL(new Blob([cover.bytes],{type:cover.mime}));
  setCoverUrl(url);
  return()=>URL.revokeObjectURL(url);
 },[metadata]);
 useEffect(()=>{const invalidate=()=>{generation.current++;controller.current?.abort();prepared.current=null;setFile(null);setMetadata(null);setTitle('');setAuthor('');setConfirmed(false);setBusy(false);setNotice('');setError('');};const unsubscribe=subscribeIdentityInvalidation(invalidate);return()=>{generation.current++;controller.current?.abort();unsubscribe();};},[]);
 async function select(input:HTMLInputElement){
  const chosen=input.files?.[0];input.value='';if(!chosen)return;
  controller.current?.abort();const c=new AbortController(),ticket=++generation.current;controller.current=c;prepared.current=null;
  setBusy(true);setFile(null);setMetadata(null);setConfirmed(false);setError('');setNotice('');
  try{
   const metadata=await inspectEpub(chosen,c.signal,true,entry?.isbn);
   if(ticket!==generation.current)return;
   setTitle(entry?.title||book?.title||metadata.title||chosen.name.replace(/\.epub$/i,'').slice(0,120));
   setAuthor(entry?.author||book?.author||metadata.author);setMetadata(metadata);setFile(chosen);
  }catch(e){if(ticket===generation.current&&!c.signal.aborted)setError(sharedError(e));}
  finally{if(ticket===generation.current)setBusy(false);}
 }
 async function upload(e:React.FormEvent){
  e.preventDefault();if(!file||busy||!confirmed)return;
  const c=new AbortController(),ticket=++generation.current,epoch=identityVersion();controller.current=c;
  setBusy(true);setProgress(0);setError('');setNotice('');
  try{
   const target=prepared.current||(entry?{book:book||await shelfApi.registerPrivateBook(entry.id),entryId:entry.id}:
    book?{book}:await shelfApi.prepareEpub({title:title.trim(),author:author.trim(),isbn:metadata?.isbn||null,coverUrl:null,intro:null,sourceUrl:null}));
   prepared.current=target;c.signal.throwIfAborted();if(epoch!==identityVersion())return;
   await uploadEpub(target.book.id,file,c.signal,percent=>{if(ticket===generation.current)setProgress(percent);},target.entryId);
   if(ticket!==generation.current)return;
   setFile(null);setMetadata(null);setConfirmed(false);setNotice('已保存到你的私人书架，可在书籍详情中直接阅读。相同版本会复用。');onUploaded();
  }catch(e){if(ticket===generation.current&&!c.signal.aborted)setError(sharedError(e));}
  finally{if(ticket===generation.current)setBusy(false);}
 }
 function cancel(){generation.current++;controller.current?.abort();setBusy(false);setProgress(0);setNotice('已取消这次上传。');}
 const isbnConflict=entry?.isbn&&metadata?.isbn&&canonicalIsbn(entry.isbn)!==canonicalIsbn(metadata.isbn);
 return <section className="shared-upload-form" aria-label="添加私人 EPUB"><h3>添加 EPUB</h3>{compact?<div className="version-upload">
   <span>仅本人可读，管理员可管理和删除文件。</span>
   <label className="button secondary reader-file-button" title="单份最多 30 MiB · 支持可调整字号的 EPUB"><Upload size={18}/>选择 EPUB<input type="file" aria-label="上传 EPUB 文件" accept=".epub,application/epub+zip" disabled={busy} onChange={e=>void select(e.currentTarget)}/></label>
  </div>:<><p className="small-copy">文件只供你自己阅读。管理员可以管理和删除文件，不能读取正文。</p><label className="button secondary reader-file-button">选择 EPUB<input type="file" aria-label="上传 EPUB 文件" accept=".epub,application/epub+zip" disabled={busy} onChange={e=>void select(e.currentTarget)}/></label><small className="shared-file-limit">单份最多 30 MiB · 支持可调整字号的 EPUB</small>
</>}
  {file&&<form onSubmit={upload}><p className="shared-file-name">{file.name}</p>{coverUrl&&<img className="epub-cover-preview" src={coverUrl} alt="EPUB 封面预览" width={82} height={116}/>}<div className="shared-metadata"><label className="field">确认书名<input required aria-label="确认书名" maxLength={120} disabled={busy||Boolean(book||entry)} value={title} onChange={e=>{prepared.current=null;setTitle(e.target.value);}}/></label><label className="field">确认作者<input required aria-label="确认作者" maxLength={100} disabled={busy||Boolean(book||entry)} value={author} onChange={e=>{prepared.current=null;setAuthor(e.target.value);}}/></label></div>{metadata?.isbn&&<p className="small-copy">文件 ISBN {metadata.isbn}{isbnConflict&&` · 书架 ISBN ${entry?.isbn}。上传后保留书架资料。`}</p>}{metadata?.intro&&<details className="epub-intro-preview"><summary>文件内简介</summary><p>{metadata.intro}</p></details>}<label className="shared-confirm"><input type="checkbox" aria-label="确认保存" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>确认资料并保存到我的私人书架</label><div className="shared-upload-actions"><button className="button primary" disabled={busy||!confirmed||!title.trim()||!author.trim()}>{busy?(progress>=99?'正在校验文件…':`正在上传 ${progress}%`):'确认上传'}</button>{busy&&<button type="button" className="text-button" onClick={cancel}>取消上传</button>}</div>{busy&&<progress aria-label="上传进度" value={progress} max={100}/>}</form>}
  {busy&&!file&&<p role="status">正在检查文件…<button className="text-button" onClick={cancel}>取消</button></p>}{notice&&<p role="status" className="small-copy">{notice}</p>}{error&&<p role="alert" className="reader-error">{error}</p>}
 </section>;
}
