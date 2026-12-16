'use client';

import {clientId} from '@/lib/client-id';
import {useState} from 'react';
import type {LibraryExhibition,LibraryPublication} from '@/lib/library/models';
import Dialog from '../shared/Dialog';
import styles from './exhibit.module.css';

export default function LibraryExhibitionEditor({publication,onSave,onClose}:{
 publication:LibraryPublication;
 onSave:(lists:LibraryExhibition[])=>Promise<void>;
 onClose:()=>void;
}){
 const [lists,setLists]=useState(publication.selection.exhibitions||[]);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const books=publication.selection.entryIds.map((id,index)=>({id,book:publication.snapshot.books[index]})).filter(row=>row.book);
 const titles=new Map(books.map(({id,book})=>[id,book.title]));
 function update(index:number,list:LibraryExhibition){setLists(current=>current.map((item,i)=>i===index?list:item));}
 function changeBook(index:number,list:LibraryExhibition,bookIndex:number,note:string){
  update(index,{...list,books:list.books.map((book,i)=>i===bookIndex?{...book,note}:book)});
 }
 function move(index:number,list:LibraryExhibition,from:number,to:number){
  const ordered=[...list.books];
  const [book]=ordered.splice(from,1);
  ordered.splice(to,0,book);
  update(index,{...list,books:ordered});
 }
 async function publish(){
  if(busy)return;
  const clean=lists.map(list=>({...list,title:list.title.trim(),books:list.books.map(book=>({...book,note:book.note.trim()}))}));
  if(clean.some(list=>!list.title||!list.books.length)){setError('每组展览需要标题和至少一本书。');return;}
  setBusy(true);setError('');
  try{await onSave(clean);}
  catch{setError('发布失败。请重新打开分享书库，核对书目后重试。');}
  finally{setBusy(false);}
 }
 return <Dialog label="编排主题展览" header={<h2>编排主题展览</h2>} closeDisabled={busy} onClose={()=>{if(!busy)onClose();}}
  footer={<button className="button primary" disabled={busy} onClick={()=>void publish()}>{busy?'正在发布…':'发布展览变更'}</button>}>
  <p>只可选用已公开的书。展览顺序和荐语在发布后对访客可见。</p>
  <fieldset disabled={busy} className={styles.editor}>
   {lists.map((list,index)=><section key={list.id}>
    <label className="field">展览标题<input value={list.title} maxLength={80} onChange={event=>update(index,{...list,title:event.target.value})}/></label>
    <ol>{list.books.map(({entryId,note},position)=><li key={entryId}>
     <strong>{titles.get(entryId)||'此书已不在公开书库'}</strong>
     <label className="field">荐语<textarea rows={2} maxLength={200} value={note} onChange={event=>changeBook(index,list,position,event.target.value)}/></label>
     <button disabled={position===0} onClick={()=>move(index,list,position,position-1)}>上移</button>
     <button disabled={position===list.books.length-1} onClick={()=>move(index,list,position,position+1)}>下移</button>
     <button onClick={()=>update(index,{...list,books:list.books.filter(book=>book.entryId!==entryId)})}>移出展览</button>
    </li>)}</ol>
    <label className="field">加入藏书<select value="" disabled={list.books.length>=24} onChange={event=>{
     if(event.target.value)update(index,{...list,books:[...list.books,{entryId:event.target.value,note:''}]});
    }}>
     <option value="">选择已公开的书</option>
     {books.filter(({id})=>!list.books.some(book=>book.entryId===id)).map(({id,book})=><option key={id} value={id}>{book.title}{book.author?' · '+book.author:''}{book.isbn?' · '+book.isbn:''}</option>)}
    </select></label>
    <button className="quiet-link" onClick={()=>setLists(current=>current.filter(item=>item.id!==list.id))}>撤下展览</button>
   </section>)}
   <button className="button secondary" disabled={!books.length||lists.length>=12} onClick={()=>setLists(current=>[...current,{id:clientId(),title:'',books:[]}])}>添加主题展览</button>
  </fieldset>
  {error&&<p role="alert">{error}</p>}
 </Dialog>;
}
