'use client';

import {useState} from 'react';
import {libraryApi} from '@/lib/library/api';
import {libraryAvatar,LIBRARY_AVATAR_SIZE} from '@/lib/library/avatar';
import type {LibraryProfile} from '@/lib/library/models';
import Dialog from '../bookshelf/Dialog';
import styles from './exhibit.module.css';

async function prepareAvatar(file:File):Promise<string>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error();
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  const size=LIBRARY_AVATAR_SIZE;
  canvas.width=canvas.height=size;
  const context=canvas.getContext('2d',{alpha:false});
  if(!context)throw Error();
  const edge=Math.min(image.width,image.height);
  context.fillStyle='#f5f0e7';
  context.fillRect(0,0,size,size);
  context.drawImage(image,(image.width-edge)/2,(image.height-edge)/2,edge,edge,0,0,size,size);
  for(const quality of [.84,.72,.60]){
   const avatar=libraryAvatar(canvas.toDataURL('image/jpeg',quality));
   if(avatar)return avatar;
  }
  throw Error();
 }finally{image.close();}
}

export default function LibraryProfileEditor({profile,onSaved,onClose}:{profile:LibraryProfile;onSaved:(value:LibraryProfile)=>void;onClose:()=>void}){
 const [draft,setDraft]=useState(profile),[links,setLinks]=useState(profile.links.join('\n'));
 const [preparing,setPreparing]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const busy=preparing||saving;
 async function selectAvatar(file:File){
  setError('');setPreparing(true);
  try{const avatar=await prepareAvatar(file);setDraft(previous=>({...previous,avatar}));}
  catch{setError('头像处理失败。请选择不超过 8 MB 的 JPEG、PNG 或 WebP 图片。');}
  finally{setPreparing(false);}
 }
 async function save(){
  if(busy)return;
  setSaving(true);setError('');
  try{
   const next=await libraryApi.updateProfile({displayTitle:draft.displayTitle,bio:draft.bio,links:links.split('\n').map(value=>value.trim()).filter(Boolean),avatar:draft.avatar??null,expectedRevision:profile.revision});
   onSaved(next);
  }catch{setError('展示资料保存失败，请重试。');}
  finally{setSaving(false);}
 }
 return <Dialog label="展示资料" header={<h2>展示资料</h2>} closeDisabled={busy} onClose={()=>{if(!busy)onClose();}}>
  <form onSubmit={event=>{event.preventDefault();void save();}}>
   <div className={styles.avatarEditor}>
    {draft.avatar&&<img className={styles.portrait} src={draft.avatar} alt="馆主头像预览" width={76} height={76}/>}
    <div><label className="field">馆主头像<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event=>{
     const file=event.target.files?.[0];event.target.value='';if(file)void selectAvatar(file);
    }}/></label>
    {draft.avatar&&<button className="quiet-link" type="button" disabled={busy} onClick={()=>setDraft(previous=>({...previous,avatar:null}))}>移除头像</button>}</div>
   </div>
   <p className="small-copy">图片会居中裁成正方形。保存后，可在「分享管理」更新公开内容。</p>
   <label className="field">书库名称<input maxLength={120} value={draft.displayTitle} onChange={event=>setDraft({...draft,displayTitle:event.target.value})}/></label>
   <label className="field">简介<textarea maxLength={1000} value={draft.bio} onChange={event=>setDraft({...draft,bio:event.target.value})}/></label>
   <label className="field">个人链接（每行一个）<textarea value={links} onChange={event=>setLinks(event.target.value)}/></label>
   {error&&<p role="alert">{error}</p>}
   <button className="button primary" disabled={busy}>{preparing?'正在处理头像…':saving?'正在保存…':'保存'}</button>
  </form>
 </Dialog>;
}
