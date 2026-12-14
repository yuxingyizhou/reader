'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Folder,FolderUp} from 'lucide-react';
import Dialog from '@/components/shared/Dialog';
import {seriesApi,seriesError} from '@/lib/series/api';
import type {SeriesChoice,SeriesConnection,SeriesFolder,SeriesMediaKind,SeriesPreview,SeriesPreviewGroup} from '@/lib/series/types';
import styles from './series.module.css';

type Props={rescanId?:string;onClose:()=>void;onSaved:(id:string)=>void};

export default function SeriesImport({rescanId,onClose,onSaved}:Props){
 const [origin,setOrigin]=useState(''),[username,setUsername]=useState(''),[password,setPassword]=useState('');
 const [folder,setFolder]=useState('/'),[listing,setListing]=useState<{folders:SeriesFolder[];mediaCount:number}|null>(null);
 const [preview,setPreview]=useState<SeriesPreview|null>(null),[title,setTitle]=useState(''),[author,setAuthor]=useState('');
 const [choices,setChoices]=useState<Record<string,SeriesChoice>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef<AbortController|null>(null);
 const connection:SeriesConnection={origin:origin.trim().replace(/\/+$/,''),username:username.trim(),password};
 useEffect(()=>()=>request.current?.abort(),[]);
 async function work(action:(signal:AbortSignal)=>Promise<void>){
  if(busy)return;
  request.current?.abort();
  const controller=new AbortController();
  request.current=controller;
  setBusy(true);setError('');
  try{await action(controller.signal);}
  catch(cause){if(!controller.signal.aborted)setError(seriesError(cause));}
  finally{if(!controller.signal.aborted)setBusy(false);}
 }
 function browse(path:string){
  void work(async signal=>{
   const data=await seriesApi.browse(connection,path,signal);
   if(!signal.aborted){setFolder(path);setListing(data);}
  });
 }
 function scan(){
  void work(async signal=>{
   const result=rescanId?await seriesApi.scan(rescanId,signal):await seriesApi.preview(connection,folder,signal);
   if(signal.aborted)return;
   setPreview(result);setTitle(result.title);setAuthor(result.author);setChoices({});setPassword('');
  });
 }
 function save(event:FormEvent){
  event.preventDefault();
  if(!preview||!title.trim())return;
  void work(async signal=>{
   const result=await seriesApi.import(preview.id,title.trim(),author.trim(),choices,signal);
   if(!signal.aborted)onSaved(result.id);
  });
 }
 function selection(group:SeriesPreviewGroup){
  return Object.hasOwn(choices,group.key)?choices[group.key]:group.choice;
 }
 function choose(group:SeriesPreviewGroup,kind:SeriesMediaKind,path:string){
  const current=selection(group);
  const previous=current&&'pdf' in current?current:{pdf:null,audio:null};
  setChoices({...choices,[group.key]:{...previous,[kind]:path||null}});
 }
 const groups=preview?.groups??[];
 const unresolved=groups.filter(group=>{
  const choice=selection(group);
  return !choice||'pdf' in choice&&!choice.pdf&&!choice.audio;
 });
 return <Dialog label={rescanId?'重新扫描专栏':'导入专栏'} header={<h2>{rescanId?'重新扫描专栏':'导入专栏'}</h2>}
  onClose={()=>{request.current?.abort();onClose();}} closeDisabled={busy}>
  {error&&<p role="alert" className={styles.error}>{error}</p>}
  {preview?<form className={styles.importForm} onSubmit={save}>
   <div className={styles.formFields}>
    <label className="field">专栏标题<input required maxLength={120} value={title} onChange={event=>setTitle(event.target.value)} disabled={busy}/></label>
    <label className="field">作者<input maxLength={100} value={author} onChange={event=>setAuthor(event.target.value)} disabled={busy}/></label>
   </div>
   <p>{preview.groups.length} 组章节 · {preview.groups.filter(group=>group.choice&&'pdf' in group.choice&&group.choice.pdf&&group.choice.audio).length} 组含 PDF 和音频</p>
   {preview.changed&&<p>新增文件 {preview.changed.added} · 有变更 {preview.changed.updated} · 找不到 {preview.changed.missing}</p>}
   {unresolved.length>0&&<p>{unresolved.length} 组需要核对</p>}
   <div className={styles.previewList}>
    {preview.groups.map(group=>{
     const choice=selection(group);
     const editable=!group.choice||group.files.length>new Set(group.files.map(file=>file.kind)).size;
     return <section key={group.key} className={styles.previewRow}>
      <h3>{group.number!==null&&<span>{String(group.number).padStart(3,'0')} </span>}{group.title}</h3>
      {!editable?<p>{group.files.map(file=>file.name).join(' · ')}</p>:<>
       <label><input type="checkbox" checked={!!(choice&&'split' in choice)} disabled={busy} onChange={event=>{
        setChoices({...choices,[group.key]:event.currentTarget.checked?{split:true}:{pdf:null,audio:null}});
       }}/>分别导入每个文件</label>
       {!(choice&&'split' in choice)&&<div className={styles.formFields}>
        {(['pdf','audio'] as const).map(kind=><label className="field" key={kind}>{kind==='pdf'?'PDF':'音频'}<select
         value={choice?.[kind]??''} disabled={busy} onChange={event=>choose(group,kind,event.currentTarget.value)}>
         <option value="">不选</option>
         {group.files.filter(file=>file.kind===kind).map(file=><option value={file.path} key={file.path}>{file.name}</option>)}
        </select></label>)}
       </div>}
      </>}
     </section>;
    })}
   </div>
   <button className="button primary" disabled={busy||unresolved.length>0||!title.trim()}>{busy?'正在保存…':'确认导入'}</button>
  </form>:rescanId?<button className="button primary" disabled={busy} onClick={scan}>{busy?'正在扫描…':'扫描更新'}</button>:
   <form className={styles.importForm} onSubmit={event=>{event.preventDefault();browse('/');}}>
    {!listing&&<>
     <div className={styles.connectionFields}>
      <label className="field">OpenList 地址<input required type="url" placeholder="https://openlist.example.com" autoComplete="off" spellCheck={false} maxLength={241} value={origin} disabled={busy} onChange={event=>setOrigin(event.target.value)}/></label>
      <label className="field">账号<input required value={username} maxLength={120} autoComplete="off" disabled={busy} onChange={event=>setUsername(event.target.value)}/></label>
      <label className="field">密码<input required type="password" value={password} maxLength={400} autoComplete="new-password" disabled={busy} onChange={event=>setPassword(event.target.value)}/></label>
     </div>
     <button className="button primary" disabled={busy||!connection.origin||!username.trim()||!password}>{busy?'正在连接…':'连接'}</button>
    </>}
    {listing&&<>
     <p className={styles.folderPath}>{folder==='/'?'OpenList 根目录':folder}</p>
     <div className={styles.folderList}>
      {folder!=='/'&&<button type="button" disabled={busy} onClick={()=>browse(folder.slice(0,folder.lastIndexOf('/'))||'/')}><FolderUp size={16}/>上一级</button>}
      {listing.folders.map(directory=><button type="button" disabled={busy} key={directory.path} onClick={()=>browse(directory.path)}><Folder size={16}/>{directory.name}</button>)}
     </div>
     {listing.mediaCount>0&&<button type="button" className="button primary" disabled={busy} onClick={scan}>{busy?'正在扫描…':'预览 '+listing.mediaCount+' 个文件'}</button>}
     {!listing.folders.length&&!listing.mediaCount&&<p>这个目录没有课程文件。</p>}
     <button type="button" className="quiet-link" disabled={busy} onClick={()=>{setListing(null);setFolder('/');}}>更换连接</button>
    </>}
   </form>}
 </Dialog>;
}
