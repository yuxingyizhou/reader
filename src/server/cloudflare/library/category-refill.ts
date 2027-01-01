import {isBookCategory,storedCategory} from '../../../lib/bookshelf/categories';
import {refillBatchSize,type CategoryResult} from '../../../lib/bookshelf/refill-contract';
import {read,statement} from '../db';
import {fail} from '../errors';
import type {Statement} from '../protocol';
import {keys,record} from './validation';

export async function planCategories(db:D1Database,owner:string,input:Record<string,unknown>,now:number){
 keys(input,['rows']);
 if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>refillBatchSize)fail('INVALID_INPUT');
 const rows=input.rows.map(item=>{
  const row=record(item);
  keys(row,['id','category','expectedRevision']);
  if(typeof row.id!=='string'||!row.id||row.id.length>128)fail('INVALID_INPUT');
  return {id:row.id,category:row.category,revision:row.expectedRevision};
 });
 const ids=rows.map(r=>r.id),unique=new Set(ids);
 if(unique.size!==rows.length)fail('INVALID_INPUT');
 const entries=await read<{id:string;category:string|null;revision:number|null}>(db,{
  sql:`SELECT e.id,d.category,d.revision FROM shelf_entries e
   LEFT JOIN library_entry_details d ON d.entry_id=e.id AND d.owner_id=e.user_id
   WHERE e.user_id=? AND e.hidden=0 AND e.id IN (${ids.map(()=>'?').join(',')})`,
  params:[owner,...ids]
 });
 const current=new Map(entries.map(e=>[e.id,e]));
 const writes:Statement[]=[];
 const results=rows.map(({id,category,revision}):CategoryResult=>{
  const book=current.get(id);
  if(!book)return {id,status:'missing'};
  if(!isBookCategory(category))return {id,status:'invalid'};
  if(storedCategory(book.category))return {id,status:'existing'};
  if(revision!==Number(book.revision??0))return {id,status:'changed'};
  // The coordinator checks the business version and the session on commit.
  writes.push(book.revision===null
   ?statement('INSERT INTO library_entry_details(entry_id,owner_id,category,tags_json,revision,updated_at) VALUES(?,?,?,?,?,?)',id,owner,category,'[]',1,now)
   :statement('UPDATE library_entry_details SET category=?,revision=revision+1,updated_at=? WHERE owner_id=? AND entry_id=? AND revision=?',category,now,owner,id,revision));
  return {id,status:'saved'};
 });
 return {writes,results};
}
