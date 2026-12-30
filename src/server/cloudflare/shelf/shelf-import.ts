import {detailsRow} from '../library/metadata';
import {validateImportDetails} from '../library/import-details';
import type {LibraryDetails} from '../../../lib/library/models';
import type {Actor,ApiRequest,Statement} from '../protocol';
import type {ImportBatchRow,ImportBatchResult,ImportMatch,ShelfItem,ShelfMetadata} from '../../../lib/bookshelf/types';
import {IMPORT_LIMITS,planImportBatch} from '../catalog/import-limits';
import {one,read,statement,version} from '../db';
import {write} from '../reading/reading';
import {fail} from '../errors';
import {canonical} from '../receipts';
import {hashInvite} from '../rooms/rooms';
import {allEntries,candidateInput,shelfIdentity,shelfItem,statusInput,checkLinkedMetadata,type ShelfRow} from './shelf-store';
import {openLibraryKeys} from '../../../lib/bookshelf/open-library';
type Source={provider:string;external_id:string;entry_id:string};
const candidateMetadata=(c:ImportBatchRow['candidate']):ShelfMetadata=>({...Object.fromEntries(openLibraryKeys.filter(k=>k in c).map(k=>[k,c[k]])),title:c.title,author:c.author,isbn:c.isbn,coverUrl:c.coverUrl,intro:c.intro,sourceUrl:c.sourceUrl});
export async function executeShelfImport(db:D1Database,actor:Actor,input:ApiRequest,now:number){
 const a=input.args,base=await version(db,'business');if(!Array.isArray(a.p_rows))fail('INVALID_INPUT');if(a.p_rows.length>500)fail('TOO_MANY_ITEMS');
 const sources=await read<Source>(db,{sql:'SELECT provider,external_id,entry_id FROM shelf_sources WHERE user_id=?',params:[actor.userId]});const entries=await allEntries(db,actor);
 if(input.method==='preview_shelf_import'){
  if(new TextEncoder().encode(JSON.stringify(a.p_rows)).length>500000)fail('PAYLOAD_TOO_LARGE',413);
  return a.p_rows.map(value=>{
   const c=candidateInput(value),duplicate=sources.find(s=>s.provider===c.provider&&s.external_id===c.externalId),key=shelfIdentity(candidateMetadata(c));
   return {rowId:c.rowId,duplicateId:duplicate?.entry_id||null,candidates:entries.filter(e=>{
    if(c.provider!=='weread')return e.identity_key===key;
    if(duplicate)return e.id===duplicate.entry_id;
    if(e.hidden)return false;
    const existing=JSON.parse(e.metadata);
    return e.identity_key===key||Boolean(c.isbn&&existing.isbn===c.isbn)||
     ((!c.isbn||!existing.isbn)&&shelfIdentity({...existing,isbn:null})===shelfIdentity({...c,isbn:null}));
   }).slice(0,10).map(shelfItem)} satisfies ImportMatch;
  });
 }
 if(typeof a.p_request_id!=='string'||!a.p_request_id||a.p_request_id.length>100)fail('INVALID_INPUT');
 if(a.p_rows.length>IMPORT_LIMITS.maxRows||planImportBatch(a.p_rows as ImportBatchRow[]).count!==a.p_rows.length)fail('BATCH_TOO_LARGE');
 const payloadHash=await hashInvite(canonical(a.p_rows)),receipt=await one<{payload_hash:string;response:string}>(db,'SELECT payload_hash,response FROM shelf_import_receipts WHERE user_id=? AND request_id=?',[actor.userId,a.p_request_id]);
 if(receipt){if(receipt.payload_hash!==payloadHash)fail('SEQ_CONFLICT',409);return JSON.parse(receipt.response) as ImportBatchResult;}
 type Planned={id:string;metadata:ShelfMetadata;identity:string;status:string;source:string;addedAt:number;externalReadAt:number|null};
 type PlannedSource={provider:string;externalId:string;entryId:string;progress:number|null;private:number};
 const detailRows=await read<Record<string,unknown>>(db,{sql:'SELECT * FROM library_entry_details WHERE owner_id=?',params:[actor.userId]}),detailMap=new Map(detailRows.map(r=>[String(r.entry_id),{...detailsRow(r),category:r.category as string|null}])),detailChanges:(LibraryDetails&{id:string})[]=[];
 const additions:Planned[]=[],updates:Planned[]=[],newSources:PlannedSource[]=[],updatedSources:PlannedSource[]=[],items:ShelfItem[]=[];let skipped=0;
 const seenRows=new Set<string>();
 for(const value of a.p_rows){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['candidate','choice'].includes(k)))fail('INVALID_INPUT');
  const c=candidateInput(value.candidate),choice=value.choice;
  if(!choice||typeof choice!=='object'||Object.keys(choice).some(k=>!['rowId','action','status','targetId'].includes(k))||choice.rowId!==c.rowId||!['new','skip','update','link'].includes(choice.action))fail('INVALID_INPUT');statusInput(choice.status);
  if(seenRows.has(c.rowId))fail('INVALID_INPUT');seenRows.add(c.rowId);if(choice.action==='skip'){skipped++;continue;}
  const bound=sources.find(s=>s.provider===c.provider&&s.external_id===c.externalId),metadata=candidateMetadata(c);let id:string,target:ShelfRow|undefined;
  if(choice.action==='new'){
   if(choice.targetId!==null&&choice.targetId!==undefined)fail('INVALID_INPUT');if(bound){skipped++;continue;}id=crypto.randomUUID();
   const planned={id,metadata,identity:shelfIdentity(metadata),status:choice.status,source:c.provider,addedAt:now,externalReadAt:c.externalReadAt?Date.parse(c.externalReadAt):null};additions.push(planned);
   target={id,user_id:actor.userId,book_id:null,metadata:JSON.stringify(metadata),identity_key:planned.identity,status:choice.status,source:c.provider,hidden:0,added_at:now,external_read_at:planned.externalReadAt,seconds:0,amber:null,last_read:null,external_progress:c.externalProgress};entries.push(target);
  }else{
   target=entries.find(e=>e.id===choice.targetId);if(!target)fail('FORBIDDEN',403);if(c.provider==='weread'&&choice.action==='link'&&target.hidden)fail('FORBIDDEN',403);id=target.id;if(bound&&bound.entry_id!==id)fail('SOURCE_ALREADY_LINKED',409);
   if(choice.action==='update'){
    checkLinkedMetadata(target,metadata);const planned={id,metadata,identity:shelfIdentity(metadata),status:target.status,source:target.source,addedAt:target.added_at,externalReadAt:c.externalReadAt?Date.parse(c.externalReadAt):target.external_read_at};updates.push(planned);
    target={...target,metadata:JSON.stringify(metadata),identity_key:planned.identity,external_read_at:planned.externalReadAt,external_progress:c.externalProgress};entries[entries.findIndex(e=>e.id===id)]=target;
   }else skipped++;
  }
  const incoming=(c as typeof c&{libraryDetails?:unknown}).libraryDetails;if(incoming!==undefined&&['new','update'].includes(choice.action)){const previous=detailMap.get(id)||detailsRow(null),next={...previous,...validateImportDetails(incoming),revision:previous.revision+1,updatedAt:now};detailMap.set(id,next);detailChanges.push({...next,id});}
  const source={provider:c.provider,externalId:c.externalId,entryId:id,progress:c.provider==='weread'&&choice.action==='link'?null:c.externalProgress,private:c.sourcePrivate?1:0};(choice.action==='update'?updatedSources:newSources).push(source);
  if(!bound)sources.push({provider:c.provider,external_id:c.externalId,entry_id:id});items.push(shelfItem(target));
 }
 const statements:Statement[]=[];
 if(additions.length)statements.push(statement("INSERT INTO shelf_entries(id,user_id,metadata,identity_key,status,source,added_at,external_read_at) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.metadata'),json_extract(value,'$.identity'),json_extract(value,'$.status'),json_extract(value,'$.source'),json_extract(value,'$.addedAt'),json_extract(value,'$.externalReadAt') FROM json_each(?)",actor.userId,JSON.stringify(additions)));
 if(updates.length){
  // One target may be updated once per batch: do not let order decide linked editions silently.
  if(new Set(updates.map(u=>u.id)).size!==updates.length)fail('INVALID_INPUT');
  statements.push(statement("UPDATE shelf_entries SET metadata=(SELECT json_extract(value,'$.metadata') FROM json_each(?) WHERE json_extract(value,'$.id')=shelf_entries.id),identity_key=(SELECT json_extract(value,'$.identity') FROM json_each(?) WHERE json_extract(value,'$.id')=shelf_entries.id),external_read_at=(SELECT json_extract(value,'$.externalReadAt') FROM json_each(?) WHERE json_extract(value,'$.id')=shelf_entries.id) WHERE user_id=? AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?))",JSON.stringify(updates),JSON.stringify(updates),JSON.stringify(updates),actor.userId,JSON.stringify(updates)));
 }
 if(detailChanges.length)statements.push(statement("INSERT INTO library_entry_details(entry_id,owner_id,rating,pages,publication_year,completed_date,started_date,category,tags_json,revision,updated_at) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.rating'),json_extract(value,'$.pages'),json_extract(value,'$.publicationYear'),json_extract(value,'$.completedDate'),json_extract(value,'$.startedDate'),json_extract(value,'$.category'),json_extract(value,'$.tags'),json_extract(value,'$.revision'),? FROM json_each(?) WHERE true ON CONFLICT(entry_id) DO UPDATE SET rating=excluded.rating,pages=excluded.pages,publication_year=excluded.publication_year,completed_date=excluded.completed_date,started_date=excluded.started_date,category=excluded.category,tags_json=excluded.tags_json,revision=excluded.revision,updated_at=excluded.updated_at",actor.userId,now,JSON.stringify(detailChanges)));
 const sourceSql="INSERT INTO shelf_sources(user_id,provider,external_id,entry_id,external_progress,source_private) SELECT ?,json_extract(value,'$.provider'),json_extract(value,'$.externalId'),json_extract(value,'$.entryId'),json_extract(value,'$.progress'),json_extract(value,'$.private') FROM json_each(?) WHERE true";
 if(newSources.length)statements.push(statement(`${sourceSql} ON CONFLICT(user_id,provider,external_id) DO NOTHING`,actor.userId,JSON.stringify(newSources)));
 if(updatedSources.length)statements.push(statement(`${sourceSql} ON CONFLICT(user_id,provider,external_id) DO UPDATE SET external_progress=excluded.external_progress,source_private=excluded.source_private`,actor.userId,JSON.stringify(updatedSources)));
 const result:ImportBatchResult={requestId:a.p_request_id,added:additions.length,updated:updates.length,skipped,items};
 statements.push(statement('INSERT INTO shelf_import_receipts(user_id,request_id,payload_hash,response,created_at) VALUES(?,?,?,?,?)',actor.userId,a.p_request_id,payloadHash,JSON.stringify(result),now));
 await write(db,statements,base);return result;
}
