'use client';
import {useEffect,useRef,useState} from 'react';
import {listUploads,deleteUpload,sharedError} from '@/lib/reader/shared-api';
import {apiFetch,subscribeIdentityInvalidation} from '@/lib/auth-client';
import type {SharedUpload,UploadPage} from '@/lib/reader/shared-types';
import {Book,RefreshCw} from 'lucide-react';
import Dialog from '../shared/Dialog';

export default function SharedUploads({compact=false,bookId,preferredHash,revision=0,onOpen,onChanged,management=false}:{compact?:boolean;bookId?:string;preferredHash?:string;revision?:number;onOpen?:(upload:SharedUpload)=>void;onChanged?:()=>void;management?:boolean}){
 const [data,setData]=useState<UploadPage|null>(null),[page,setPage]=useState(1),[version,setVersion]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(''),[removing,setRemoving]=useState<SharedUpload|null>(null),[confirmation,setConfirmation]=useState(''),[deleting,setDeleting]=useState(false);
 const generation=useRef(0);
 const [cover,setCover]=useState({id:'',busy:false,message:''});
 async function recover(id:string){
  if(cover.busy)return;
  const ticket=generation.current;
  setCover({id,busy:true,message:''});
  const messages={existing:'已有封面，已保留。',saved:'封面已补取，返回书库即可查看。',deleted:'封面已手动删除，未覆盖。',missing:'文件中没有可提取的封面。',unmatched:'未能匹配唯一书架条目，请核对版本。'};
  try{
   const {result}=await apiFetch<{result:keyof typeof messages}>('/api/reader/uploads/'+id+'/cover',{method:'POST',body:'{}'});
   if(ticket===generation.current)setCover({id,busy:false,message:messages[result]});
  }catch{if(ticket===generation.current)setCover({id,busy:false,message:'补取失败，请稍后重试。'});}
 }

 useEffect(()=>subscribeIdentityInvalidation(()=>{generation.current++;setData(null);setRemoving(null);setConfirmation('');setError('');}),[]);
 useEffect(()=>{const c=new AbortController(),ticket=++generation.current;setLoading(true);setCover({id:'',busy:false,message:''});setError('');setData(null);void listUploads(bookId,page,c.signal,preferredHash,management).then(result=>{if(ticket===generation.current){setData(result);setPage(result.page);}}).catch(e=>{if(ticket===generation.current&&!c.signal.aborted)setError(sharedError(e));}).finally(()=>{if(ticket===generation.current)setLoading(false);});return()=>{generation.current++;c.abort();};},[bookId,preferredHash,page,revision,version,management]);
 async function remove(){if(!removing||deleting||confirmation!==removing.filename)return;const ticket=generation.current;setDeleting(true);try{await deleteUpload(removing);if(ticket===generation.current){setRemoving(null);setConfirmation('');setVersion(v=>v+1);onChanged?.();}}catch(e){if(ticket===generation.current)setError(sharedError(e));}finally{if(ticket===generation.current)setDeleting(false);}}
 return <section className={`shared-versions${management?' shared-management':''}`} aria-label={management?'私人文件管理':'可读的私人文件'}><div className="shared-list-heading"><h3>{compact?'我的 EPUB':management?'EPUB 文件管理':bookId?'这本书的 EPUB 文件':'我的 EPUB 文件'}</h3><button className="text-button" disabled={loading} onClick={()=>setVersion(v=>v+1)}>{compact&&<RefreshCw size={16}/>}刷新列表</button></div>
  {loading&&<p className="small-copy" role="status">正在整理书库…</p>}{error&&<p className="reader-error" role="alert">{error}</p>}{data&&!data.total&&<p className="shared-empty">{management?'还没有 EPUB 文件。用户上传后会显示在这里。':'还没有私人文件，可以从自己的 EPUB 开始。'}</p>}
  <div className={bookId?'shared-version-list':'shared-library-grid'}>{data?.items.map(item=><article className="shared-book" key={item.id}>{compact?<><span className="version-icon"><Book size={26}/></span>
   <div className="version-info"><h4>{item.title}</h4>
    <p>{item.author} · {(item.bytes/1024/1024).toFixed(1)} MiB · {new Date(item.createdAt).toLocaleDateString('zh-CN')}</p>
    <small className="shared-file-name" title={item.filename}>{item.filename}</small>
   </div></>:<><span className="shared-book-format">EPUB{item.mine?' · 我上传的':''}</span><h4>{item.title}</h4><p>{item.author}</p><small className="shared-file-name" title={item.filename}>{item.filename}</small><small>{(item.bytes/1024/1024).toFixed(1)} MiB · {new Date(item.createdAt).toLocaleDateString('zh-CN')}</small></>}<div className="shared-book-actions">{onOpen&&<button className={compact?"button primary":"button secondary"} onClick={()=>onOpen(item)}>{bookId?'使用此版本':'打开阅读'}</button>}{item.mine&&!management&&item.filename.toLowerCase().endsWith('.epub')&&<button className="text-button" disabled={cover.busy} onClick={()=>void recover(item.id)}>{cover.busy&&cover.id===item.id?'正在补取…':'补取封面'}</button>}{item.canDelete&&<button className="text-button admin-danger-text" onClick={()=>{setRemoving(item);setConfirmation('');setError('');}}>删除文件</button>}</div>{cover.id===item.id&&cover.message&&<small role="status">{cover.message}</small>}</article>)}</div>
  {data&&data.pages>1&&<nav className="collection-pagination" aria-label="私人文件分页"><button disabled={loading||page<=1} onClick={()=>setPage(page-1)}>上一页</button><span>第 {data.page} / {data.pages} 页 · 共 {data.total} 份</span><button disabled={loading||page>=data.pages} onClick={()=>setPage(page+1)}>下一页</button></nav>}
  {removing&&<Dialog label="删除私人文件" onClose={()=>{if(!deleting)setRemoving(null);}}><h2>删除这份 EPUB？</h2><p className="shared-file-name">{removing.filename}</p><p className="small-copy">将删除这份云端文件。阅读记录、私人笔记和琥珀仍然保留；已下载到本机的文件不会被远程清除。</p><label className="field">输入文件名确认<input aria-label="输入文件名确认" value={confirmation} disabled={deleting} onChange={e=>setConfirmation(e.target.value)}/></label><div className="shared-upload-actions"><button className="button secondary" disabled={deleting} onClick={()=>setRemoving(null)}>取消</button><button className="button admin-danger" disabled={deleting||confirmation!==removing.filename} onClick={()=>void remove()}>{deleting?'正在删除…':'确认删除文件'}</button></div>{error&&<p role="alert">{error}</p>}</Dialog>}
 </section>;
}
