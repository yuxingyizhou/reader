'use client';
import {ArrowLeft,Settings2,Globe,BookOpen,LockKeyhole} from 'lucide-react';
import {useState} from 'react';
import dynamic from 'next/dynamic';
const NotesDialog=dynamic(()=>import('./NotesDialog'));
import {libraryApi} from '@/lib/library/api';
import type {LibraryProfile} from '@/lib/library/models';
import LibraryShareDialog from './LibraryShareDialog';
import JevSettingsDialog from './JevSettingsDialog';
import LibraryProfileEditor from './LibraryProfileEditor';
import css from './atlas/chart.module.css';
export default function OwnerTools({live,refresh}:{live:boolean;refresh:()=>void}){
 const [panel,set]=useState(''),[profile,load]=useState<LibraryProfile>();
 const close=()=>set('');
 return <div className={css.owner}>
  <a href="/bookshelf"><ArrowLeft size={17}/>返回私人书库</a>
  <span>{live?<Globe size={15}/>:<LockKeyhole size={15}/>}{live?'已公开':'仅自己可见'}</span>
  <button className={css.publish} onClick={()=>set('share')}><Settings2 size={16}/>{live?'展示设置':'发布书库'}</button>
  <button onClick={()=>void libraryApi.profile().then(p=>{load(p);set('profile');}).catch(()=>set('error'))}><BookOpen size={16}/>书库资料</button>
  <button onClick={()=>set('jev')}><Settings2 size={16}/>智能找书设置</button>
  <button onClick={()=>set('notes')}>阅读摘记</button>
  {panel==='notes'&&<NotesDialog close={close} refresh={refresh}/>}
  {panel==='error'&&<span role="alert">读取失败，请重试</span>}
  {panel==='share'&&<LibraryShareDialog onChanged={refresh} onClose={close}/>}
  {panel==='profile'&&profile&&<LibraryProfileEditor profile={profile} onSaved={()=>{close();refresh();}} onClose={close}/>}
  {panel==='jev'&&<JevSettingsDialog onChanged={refresh} onClose={close}/>}
 </div>;
}
