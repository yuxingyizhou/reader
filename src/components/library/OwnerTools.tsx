'use client';
import {useState} from 'react';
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
  {!live&&<span>仅自己可见</span>}<button onClick={()=>set('share')}>{live?'已公开 · 展示设置':'发布书库'}</button>
  <button onClick={()=>void libraryApi.profile().then(p=>{load(p);set('profile');}).catch(()=>set('error'))}>书库资料</button>
  <button onClick={()=>set('jev')}>智能找书设置</button>
  {panel==='error'&&<span role="alert">读取失败，请重试</span>}
  {panel==='share'&&<LibraryShareDialog onChanged={refresh} onClose={close}/>}
  {panel==='profile'&&profile&&<LibraryProfileEditor profile={profile} onSaved={()=>{close();refresh();}} onClose={close}/>}
  {panel==='jev'&&<JevSettingsDialog onChanged={refresh} onClose={close}/>}
 </div>;
}
