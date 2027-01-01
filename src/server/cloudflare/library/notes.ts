import {noteKey,useDocuments} from './note-documents';
import {sha256Hex} from '../../../lib/digest';
import {one,read,statement} from '../db';
import {fail} from '../errors';
import {record} from './validation';
import {requestWeread} from '../../../lib/weread/client';
import type {ReadingNote,NoteTarget,NotePage,SharedHighlight} from '../../../lib/library/models';

export async function targets(db:D1Database,owner:string){
 const rows=await read<{id:string;title:string;external_id:string|null}>(db,statement(
  "SELECT e.id,json_extract(e.metadata,'$.title') title,s.external_id FROM shelf_entries e LEFT JOIN shelf_sources s ON e.id=s.entry_id AND e.user_id=s.user_id AND s.provider='weread' WHERE e.user_id=? AND e.hidden=0 ORDER BY e.id",owner));
 const entries=new Map<string,NoteTarget>();
 for(const row of rows)entries.set(row.id,{id:row.id,title:row.title,bookId:entries.has(row.id)?undefined:row.external_id||undefined});
 return Array.from(entries.values());
}
export async function notesFor(db:D1Database,owner:string,id:string):Promise<NotePage>{
 if(useDocuments(db)){
  const doc=await one<{payload:string}>(db,'SELECT payload FROM device_documents WHERE owner_id=? AND doc_key=?',[owner,await noteKey(id)]);
  if(!doc)return {notes:[],revision:0};
  const {revision,notes,started,finished}=JSON.parse(doc.payload);
  return {revision,notes,started,finished};
 }
 const row=await one<{notes_json:string;revision:number}>(db,'SELECT notes_json,revision FROM library_book_notes WHERE owner_id=? AND entry_id=?',[owner,id]);
 return row?{...JSON.parse(row.notes_json),revision:row.revision}:{notes:[],revision:0};
}
const str=(s:unknown)=>typeof s==='string'?s.trim():typeof s==='number'?String(s):'';
export function mergeNotes(old:ReadingNote[],raw:unknown,source:string,now:number){
 const next=new Map(old.map(n=>[n.id,n]));
 const payload=record(raw);
 const chapters=new Map<string,string>();
 if(Array.isArray(payload.chapters))for(const ch of payload.chapters){
  if(ch?.chapterUid!=null&&typeof ch.title==='string')chapters.set(str(ch.chapterUid),ch.title.trim().slice(0,120));
 }
 if(!['updated','reviews','items'].some(k=>Array.isArray(payload[k])))fail('INVALID_INPUT');
 for(const [field,kind] of [['updated','line'],['reviews','review'],['items','popular']] as const){
  const list=payload[field]??[];
  if(!Array.isArray(list))fail('INVALID_INPUT');
  for(const item of kind==='popular'?list.slice(0,20):list){
   const row=record(item?.review??item);
   if(row.bookId!=null&&str(row.bookId)!==source)fail('INVALID_INPUT');
   const text=str(kind==='review'?row.content:row.markText);
   const chapter=str(row.chapterUid),range=str(row.range);
   const externalId=str(row.reviewId??row.bookmarkId)||(kind==='popular'&&range&&chapter?chapter+'@'+range:'');
   if(!externalId||!text||text.length>30000||externalId.length>300)fail('INVALID_INPUT');
   const id=JSON.stringify([source,kind,externalId]),prior=next.get(id);
   const chapterTitle=chapters.get(chapter)||prior?.chapterTitle;
   const heat=Number(row.totalCount??row.count??row.markCount);
   next.set(id,{kind,text,externalId,id,chapter,chapterTitle,range,created:Number(row.createTime)||undefined,
    abstract:str(row.abstract),heat:kind==='popular'&&Number.isSafeInteger(heat)&&heat>0?heat:undefined,
    fetched:now,comment:prior?.comment||'',shared:!!prior?.shared&&prior.text===text&&prior.chapter===chapter&&prior.range===range&&prior.chapterTitle===chapterTitle});
  }
 }
 return [...next.values()];
}
export async function saveNotes(db:D1Database,owner:string,id:string,v:Record<string,unknown>,now:number){
 const book=(await targets(db,owner)).find(t=>t.id===id);
 if(!book)fail('NOT_FOUND',404);
 const page=await notesFor(db,owner,id);
 if(v.revision!==page.revision)fail('CONFLICT',409);
 if(v.edit){
  const edit=record(v.edit),n=page.notes.find(n=>n.id===edit.id);
  if(!n||typeof edit.comment!=='string'||edit.comment.length>500||typeof edit.shared!=='boolean'||(edit.shared&&n.text.length>300))fail('INVALID_INPUT');
  n.comment=edit.comment;n.shared=edit.shared;
 }else{
  if(v.bookId&&book.bookId!==v.bookId)fail('CONFLICT',409);
  const input=record(v.payload);
  for(const k of ['started','finished'] as const){
   const seconds=input[k];
   if(typeof seconds==='number'&&Number.isSafeInteger(seconds)&&seconds>0&&seconds<=now/1000)page[k]=seconds;
  }
  page.notes=mergeNotes(page.notes,v.payload,book.bookId||id,now);
 }
 const json=JSON.stringify({notes:page.notes,started:page.started,finished:page.finished});
 if(new TextEncoder().encode(json).length>1800000)fail('RESPONSE_TOO_LARGE',413);
 if(useDocuments(db)){
  const result={...page,revision:page.revision+1};
  const payload=JSON.stringify({...result,entryId:id,updatedAt:now});
  const key=await noteKey(id),stamp=await sha256Hex(payload);
  const change=page.revision
   ?statement('UPDATE device_documents SET payload=?,stamp=? WHERE owner_id=? AND doc_key=?',payload,stamp,owner,key)
   :statement('INSERT INTO device_documents(owner_id,doc_key,payload,stamp) VALUES(?,?,?,?)',owner,key,payload,stamp);
  return {result,change};
 }
 const change=page.revision?statement('UPDATE library_book_notes SET notes_json=?,revision=revision+1,updated_at=? WHERE entry_id=? AND owner_id=?',json,now,id,owner):
  statement('INSERT INTO library_book_notes(entry_id,owner_id,notes_json,revision,updated_at) VALUES(?,?,?,1,?)',id,owner,json,now);
 return {change,result:{...page,revision:page.revision+1}};
}
export async function highlights(db:D1Database,owner:string,ids:string[]){
 const positions=new Map(ids.map((id,i)=>[id,i])),out:SharedHighlight[]=[];
 const rows=await read<{entry_id:string;notes_json:string}>(db,statement(useDocuments(db)
  ?"SELECT JSON_UNQUOTE(JSON_EXTRACT(payload,'$.entryId')) AS entry_id,payload AS notes_json FROM device_documents WHERE owner_id=? AND doc_key LIKE 'private:notes:%' ORDER BY seq DESC"
  :'SELECT entry_id,notes_json FROM library_book_notes WHERE owner_id=? ORDER BY updated_at DESC',owner));
 for(const row of rows){
  const index=positions.get(row.entry_id);
  if(index===undefined)continue;
  for(const n of (JSON.parse(row.notes_json) as NotePage).notes){
   if(n.shared===true&&n.text.length<=300)out.push({index,kind:n.kind==='popular'?'popular':'curator',text:n.text,chapter:n.chapterTitle,comment:n.comment||undefined,heat:n.kind==='popular'?n.heat:undefined});
  }
 }
 return out;
}
export async function fetchNotes(key:string,bookId:string,mode:string,signal:AbortSignal,fetcher=fetch){
 const timeout=AbortSignal.any([signal,AbortSignal.timeout(25000)]);
 const call=(name:string,p:Record<string,unknown>)=>requestWeread(fetcher,key,timeout,1500000,name,p);
 if(mode==='popular'){
  const result=await call('/book/bestbookmarks',{bookId});
  if(!Array.isArray(result?.items))throw Error('UPSTREAM_INVALID');
  return {items:result.items.slice(0,20),chapters:result.chapters};
 }
 const notebooks=mode==='notebooks',seen=new Set<string>(),items:unknown[]=[];
 let cursor=0;
 for(let i=0;i<30;i++){
  const result=notebooks?await call('/user/notebooks',{count:50,lastSort:cursor}):await call('/review/list/mine',{bookid:bookId,count:50,synckey:cursor});
  const page=notebooks?result?.books:result?.reviews;
  if(!Array.isArray(page))throw Error('UPSTREAM_INVALID');
  items.push(...page);
  if(!result.hasMore){
   if(notebooks)return {books:items.map(record).filter(b=>Number(b.noteCount)>0||Number(b.reviewCount)>0).map(b=>str(b.bookId)).filter(Boolean)};
   const lines=await call('/book/bookmarklist',{bookId});
   if(!Array.isArray(lines?.updated))throw Error('UPSTREAM_INVALID');
   const info=await call('/book/readinfo',{bookId});
   return {updated:lines.updated,reviews:items,chapters:lines.chapters,started:info?.readingBookDate,finished:info?.finishedDate};
  }
  cursor=notebooks?page.at(-1)?.sort:result.synckey;
  if(!cursor||seen.has(String(cursor)))throw Error('UPSTREAM_INVALID');
  seen.add(String(cursor));
 }
 throw Error('RESPONSE_TOO_LARGE');
}
