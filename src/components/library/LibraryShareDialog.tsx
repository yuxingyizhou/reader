'use client';

import {useEffect,useState} from 'react';
import {ExternalLink,Link2} from 'lucide-react';
import {libraryApi} from '@/lib/library/api';
import type {LibraryExhibition,LibraryPublication,PublicationScope} from '@/lib/library/models';
import Dialog from '../shared/Dialog';
import LibraryExhibitionEditor from './LibraryExhibitionEditor';
import styles from './share.module.css';

const defaultScope:PublicationScope={articles:false,subscriptions:false,reading:false};
const options=[
 {key:'articles',label:'公开文章'},
 {key:'subscriptions',label:'公开订阅'},
 {key:'bookStatus',label:'公开逐本阅读状态',description:'展示已读、在读、想读及分类统计，不含进度。'},
 {key:'bookRating',label:'公开逐本评分',description:'展示书籍星级，结合阅读状态生成已读评价。'},
 {key:'rssStarred',label:'公开 RSS 收藏',description:'仅分享收藏文章的标题、来源、日期和安全原文链接。'},
 {key:'notes',label:'公开所选摘记',description:'只展示在摘记管理中逐条确认的内容。'},
 {key:'epubCovers',label:'公开 EPUB 封面',description:'仅展示内嵌封面，电子书文件仍为私有。'},
 {key:'reading',label:'公开阅读记录',description:'五星书籍和每年读完的书目数量。'},
] as const;

export default function LibraryShareDialog({onClose,onChanged}:{onClose:()=>void;onChanged?:()=>void}){
 const [publication,setPublication]=useState<LibraryPublication|null>(null);
 const [draft,setDraft]=useState(false);
 const [scope,setScope]=useState(defaultScope);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[retry,setRetry]=useState(0);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [editingExhibitions,setEditingExhibitions]=useState(false);

 useEffect(()=>{
  let active=true;
  setLoading(true);setError('');
  void libraryApi.publication().then(value=>{
   if(!active)return;
   setPublication(value);setDraft(!!value?.enabled);setScope(value?.selection.scope||defaultScope);
  }).catch(()=>{if(active)setError('分享设置加载失败。');}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[retry]);

 const enabled=publication?.enabled===true;
 const legacy=enabled&&!publication?.selection.scope;
 const url=enabled&&publication?location.origin+'/shelf-public?slug='+encodeURIComponent(publication.slug):'';
 async function publishExhibitions(lists:LibraryExhibition[]){
  if(!publication)return;
  const next=await libraryApi.publishExhibitions(lists,publication.revision);
  setPublication(next);setEditingExhibitions(false);setNotice('公开展览已更新。');onChanged?.();
 }
 async function save(nextEnabled:boolean,nextScope:PublicationScope){
  if(loading||saving||error)return;
  setSaving(true);setNotice('');
  try{
   const next=await libraryApi.publishScope(nextEnabled,nextScope,publication?.revision||0);
   setPublication(next);setScope(next.selection.scope||nextScope);
   setNotice(nextEnabled?'公开内容已更新。':'分享设置已保存。');onChanged?.();
  }catch{
   setNotice('');setError('保存失败。请重新加载设置后重试。');
  }finally{setSaving(false);}
 }

 return <><Dialog className={styles.dialog} label="分享书库" header={<h2>分享书库</h2>} closeDisabled={saving} onClose={()=>{if(!saving)onClose();}}>
  {loading?<p role="status">正在读取分享设置…</p>:<>
   <label className={styles.master}>
    <span><strong>公开书库</strong><small>开启后公开全部书目和已填写的展示资料。</small></span>
    <input type="checkbox" role="switch" aria-label="公开书库" checked={draft} disabled={saving||!!error} onChange={event=>setDraft(event.target.checked)}/>
   </label>
   <div className={styles.options} aria-label="公开内容范围">
    {options.map(option=><label key={option.key}>
     <span>{option.label}{'description' in option&&<small>{option.description}</small>}</span>
     <input type="checkbox" role="switch" aria-label={option.label} checked={!!scope[option.key]} disabled={saving||!!error||legacy}
      onChange={event=>setScope({...scope,[option.key]:event.target.checked})}/>
    </label>)}
   </div>
   {(draft!==enabled||options.some(o=>!!scope[o.key]!==!!publication?.selection.scope?.[o.key]))&&<p role="status">{draft?(enabled?'即将更新':'即将公开')+'全部书目和展示资料'+options.filter(o=>scope[o.key]).map(o=>' · '+o.label).join(''):'将关闭访客访问'}</p>}
   <button className="button primary" disabled={saving||!!error||(legacy&&draft)} onClick={()=>void save(draft,scope)}>{draft?enabled?'保存展示设置':'确认发布':enabled?'确认撤回':'保存设置'}</button>
   {legacy&&<p>当前链接仍使用原有的选书范围。关闭再开启即可公开全部书目。</p>}
   {url&&<div className={styles.links}>
    <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true"/>查看访客页面</a>
    <button type="button" onClick={()=>void navigator.clipboard.writeText(url).then(()=>setNotice('链接已复制。')).catch(()=>setNotice('可从访客页面的地址栏复制链接。'))}>
     <Link2 size={16} aria-hidden="true"/>复制链接
    </button>
    {!legacy&&<button type="button" disabled={saving||!!error} onClick={()=>void save(true,scope)}>更新公开内容</button>}
    <button type="button" disabled={saving} onClick={()=>setEditingExhibitions(true)}>编排主题展览</button>
   </div>}
  </>}
  {error&&<p role="alert">{error} <button type="button" onClick={()=>setRetry(value=>value+1)}>重新加载</button></p>}
  {(saving||notice)&&<p role="status" className={styles.status}>{saving?'正在保存…':notice}</p>}
 </Dialog>{editingExhibitions&&publication&&<LibraryExhibitionEditor publication={publication} onSave={publishExhibitions} onClose={()=>setEditingExhibitions(false)}/>}</>;
}
