'use client';
import {useEffect,useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import type {RssImportPreview,RssImportResult} from '@/lib/library/rss';
import Dialog from '../bookshelf/Dialog';
import styles from './rss.module.css';

export default function RssOpmlDialog({onClose,onImported}:{onClose:()=>void;onImported:()=>void}){
 const [file,setFile]=useState<File|null>(null);
 const [keepGroups,setKeepGroups]=useState(true);
 const [preview,setPreview]=useState<RssImportPreview|null>(null);
 const [result,setResult]=useState<RssImportResult|null>(null);
 const [busy,setBusy]=useState(false);
 const [previewing,setPreviewing]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  if(!file)return;
  const controller=new AbortController();
  if(file.size>1024*1024){setError('文件不能超过 1 MB。');setPreviewing(false);return;}
  void file.text().then(opml=>libraryApi.rssOpmlPreview(opml,keepGroups,controller.signal))
   .then(value=>{if(!controller.signal.aborted)setPreview(value);})
   .catch(cause=>{
    if(controller.signal.aborted)return;
    setError(String(cause).includes('OPML_TOO_LARGE')?'一次最多导入 1000 个订阅源，文件不能超过 1 MB。':
     String(cause).includes('OPML_INVALID')?'无法读取此 OPML 文件，请检查导出格式。':'预览失败，请重新选择文件。');
   }).finally(()=>{if(!controller.signal.aborted)setPreviewing(false);});
  return()=>controller.abort();
 },[file,keepGroups]);
 async function save(){
  if(!file||!preview?.valid||busy||previewing)return;
  setBusy(true);setError('');
  try{
   const imported=await libraryApi.rssOpmlImport(await file.text(),keepGroups);
   setResult(imported);
   if(imported.added)onImported();
  }catch{setError('导入失败，可以重试。');}
  finally{setBusy(false);}
 }
 return <Dialog label="导入 OPML" header={<h2>导入 OPML</h2>} closeDisabled={busy} onClose={()=>{if(!busy)onClose();}}
  footer={<>
   <button className="button secondary" disabled={busy} onClick={onClose}>{result?'完成':'取消'}</button>
   {!result&&<button className="button primary" disabled={busy||previewing||!preview?.valid} onClick={()=>void save()}>
    {busy?'正在导入…':preview?.valid?`导入 ${preview.valid} 个订阅源`:'导入订阅源'}
   </button>}
  </>}>
  {result?<p role="status">已导入 {result.added} 个订阅源。{result.skipped>0&&`跳过 ${result.skipped} 个重复来源。`}{result.invalid>0&&`跳过 ${result.invalid} 个无效地址。`}</p>:<>
   <label className="field">OPML 文件<input type="file" accept=".opml,.xml,application/xml,text/xml" disabled={busy}
    onChange={event=>{
     const next=event.target.files?.[0]??null;
     setPreview(null);setError('');setPreviewing(!!next);setFile(next);
    }}/></label>
   <label className={styles.feishuToggle}><input type="checkbox" checked={keepGroups} disabled={busy} onChange={event=>{
    setPreview(null);setError('');setPreviewing(!!file);setKeepGroups(event.target.checked);
   }}/>保留 OPML 分类</label>
   {previewing&&<p role="status">正在读取订阅源…</p>}
   {preview&&<>
    <p role="status">共 {preview.total} 个来源，可导入 {preview.valid} 个{preview.groups>0&&`，涉及 ${preview.groups} 个分类`}。</p>
    {(preview.skipped>0||preview.invalid>0||preview.upgraded>0)&&<p className={styles.meta}>
     {preview.skipped>0&&`跳过 ${preview.skipped} 个重复来源。`}
     {preview.invalid>0&&`跳过 ${preview.invalid} 个无效地址。`}
     {preview.upgraded>0&&`${preview.upgraded} 个 HTTP 地址已转换为 HTTPS。`}
    </p>}
    {preview.sample.length>0&&<ul className={styles.importSample}>
     {preview.sample.map((entry,index)=><li key={index}><strong>{entry.title}</strong>{entry.category&&<small>{entry.category}</small>}</li>)}
    </ul>}
    {preview.valid>preview.sample.length&&<p className={styles.meta}>另有 {preview.valid-preview.sample.length} 个订阅源将一并导入。</p>}
   </>}
  </>}
  {error&&<p role="alert">{error}</p>}
 </Dialog>;
}
