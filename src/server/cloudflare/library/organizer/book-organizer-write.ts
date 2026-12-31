import type {OrganizerAcceptance,OrganizerField,OrganizerFields} from '../../../../lib/library/book-organizer';
import type {Env} from '../../env';
import type {Actor,Statement} from '../../protocol';
import {one,read,statement} from '../../db';
import {fail} from '../../errors';
import {automation,currentBook,openProposal,organizerVocabulary,type BookProposal} from './book-organizer';
import {keys,text} from '../validation';

export const organizerFields=['intro','category','tags'] as const;
type Value=string|string[]|null;
type Change={field:OrganizerField;before:Value;after:Value};
type AuditField={field:OrganizerField;before_value:string;after_value:string;active:number;public_active:number;publication_id:string|null;public_before:string|null};
type SnapshotBook=Partial<Record<OrganizerField,Value>>&{title:string;author:string;isbn?:string|null};
type Publication={id:string;revision:number;snapshot_json:string;selection_json:string;published_at:number};
export async function fieldLocks(db:D1Database,owner:string,entryId:string) {
 return (await read<{field:OrganizerField}>(db,statement(
  'SELECT field FROM library_organizer_field_locks WHERE owner_id=? AND entry_id=?',owner,entryId
 ))).map(row=>row.field);
}
const blank=(value:Value|undefined)=>Array.isArray(value)?value.length===0:!value?.trim();

function bookUpdates(owner:string,entryId:string,changes:Change[],now:number):Statement[]{
 const statements:Statement[]=[];
 const intro=changes.find(change=>change.field==='intro');
 const category=changes.find(change=>change.field==='category');
 const tags=changes.find(change=>change.field==='tags');
 if(intro)statements.push(statement("UPDATE shelf_entries SET metadata=json_set(metadata,'$.intro',?) WHERE user_id=? AND id=?",intro.after,owner,entryId));
 if(category||tags)statements.push(statement(`INSERT INTO library_entry_details(entry_id,owner_id,category,tags_json,updated_at) VALUES(?,?,?,?,?)
  ON CONFLICT(entry_id) DO UPDATE SET category=CASE WHEN ? THEN excluded.category ELSE library_entry_details.category END,
  tags_json=CASE WHEN ? THEN excluded.tags_json ELSE library_entry_details.tags_json END,
  revision=library_entry_details.revision+1,updated_at=excluded.updated_at`,
  entryId,owner,category?.after??null,JSON.stringify(tags?.after??[]),now,Number(!!category),Number(!!tags)));
 return statements;
}

async function publicBook(db:D1Database,owner:string,entryId:string,includeDisabled=false){
 const row=await one<Publication>(db,'SELECT id,revision,snapshot_json,selection_json,published_at FROM library_publications WHERE owner_id=? AND (enabled=1 OR ?)',[owner,Number(includeDisabled)]);
 if(!row)return null;
 const snapshot=JSON.parse(row.snapshot_json);
 const selection=JSON.parse(row.selection_json);
 const position=Array.isArray(selection.entryIds)?selection.entryIds.indexOf(entryId):-1;
 if(position<0||selection.entryIds.lastIndexOf(entryId)!==position||!Array.isArray(snapshot.books)||
  snapshot.books.length!==selection.entryIds.length||!snapshot.books[position])return null;
 return {row,snapshot,book:snapshot.books[position] as SnapshotBook,fields:selection.fields as string[]};
}
const publicUpdate=(owner:string,current:NonNullable<Awaited<ReturnType<typeof publicBook>>>)=>
 statement('UPDATE library_publications SET snapshot_json=?,revision=revision+1 WHERE owner_id=? AND revision=?',
  JSON.stringify(current.snapshot),owner,current.row.revision);

export async function planOrganizerWrite(env:Env,actor:Pick<Actor,'userId'|'role'>,proposal:BookProposal,fields:OrganizerFields,now:number){
 const {DB:db}=env,{userId:owner}=actor,{entryId}=proposal;
 const [current,vocabulary,locks,flags]=await Promise.all([
  currentBook(db,owner,entryId),organizerVocabulary(db,owner),fieldLocks(db,owner,entryId),automation(db,owner)
 ]);
 const result:OrganizerAcceptance={intro:'skipped',category:'skipped',tags:'skipped'};
 const restricted=proposal.sources.find(source=>source.license==='public-display-permitted');
 const withdrawn=restricted&&((restricted.expiresAt!==undefined&&restricted.expiresAt<=now)||
  await one(db,'SELECT 1 FROM library_organizer_revoked_sources WHERE owner_id=? AND url=?',[owner,restricted.url]));
 const valid=current.identity===proposal.identity&&vocabulary.revision===proposal.revision&&proposal.expires>=now;
 const proposed:Record<OrganizerField,Value>={
  intro:proposal.intro,
  category:vocabulary.terms.find(term=>term.id===proposal.categoryId&&term.kind==='category')?.label??null,
  tags:proposal.tagIds.map(id=>vocabulary.terms.find(term=>term.id===id&&term.kind!=='category')?.label??'').filter(Boolean)
 };
 const changes:Change[]=[];
 for(const field of organizerFields){
  const value=proposed[field];
  if(!fields[field]||blank(value))continue;
  if(!valid||(field==='intro'&&withdrawn)||locks.includes(field)||(!blank(current[field])&&!(field==='intro'&&proposal.replaceIntro===current.intro))){result[field]='conflict';continue;}
  changes.push({field,before:current[field],after:value});
  result[field]='saved';
 }
 if(!changes.length)return {result,statements:[]};
 const statements=bookUpdates(owner,entryId,changes,now), id=crypto.randomUUID();
 const published=actor.role==='admin'&&flags?.auto_publish?await publicBook(db,owner,entryId):null;
 const sameBook=published&&published.book.title===current.book.title&&published.book.author===current.book.author&&
  (published.book.isbn||null)===(current.book.isbn||null);
 const synchronized=new Map<OrganizerField,string>();
 if(published&&sameBook){
  for(const {field,after} of changes){
   if(!blank(published.book[field])||
    (field==='intro'?!proposal.sources.length:!published.fields?.includes(field)))continue;
   synchronized.set(field,JSON.stringify({present:Object.hasOwn(published.book,field),value:published.book[field]??null}));
   published.book[field]=after;
  }
  if(synchronized.size)statements.push(publicUpdate(owner,published));
 }
 const evidence={evidenceIds:proposal.evidenceIds,edition:proposal.edition,facts:proposal.facts,sources:proposal.sources,match:proposal.match,vocabularyRevision:proposal.revision,policyVersion:1};
 statements.push(statement('INSERT INTO library_organizer_audits(id,owner_id,entry_id,evidence,created_at) VALUES(?,?,?,?,?)',id,owner,entryId,JSON.stringify(evidence),now));
 for(const {field,before,after} of changes){
  const publicBefore=synchronized.get(field);
  statements.push(statement(`INSERT INTO library_organizer_audit_fields(audit_id,field,before_value,after_value,public_before,publication_id,public_active)
   VALUES(?,?,?,?,?,?,?)`,id,field,JSON.stringify(before),JSON.stringify(after),publicBefore??null,publicBefore?published!.row.id:null,Number(!!publicBefore)));
 }
 return {result:{...result,auditId:id},statements};
}

export async function applyBookProposal(env:Env,actor:Actor,input:Record<string,unknown>,now:number){
 keys(input,['token',...organizerFields]);
 for(const field of organizerFields)if(input[field]!==undefined&&typeof input[field]!=='boolean')fail('INVALID_INPUT');
 const fields={intro:input.intro===true,category:input.category===true,tags:input.tags===true};
 if(!Object.values(fields).some(Boolean))fail('INVALID_INPUT');
 return planOrganizerWrite(env,actor,await openProposal(env,actor.userId,input.token,now),fields,now);
}

export async function undoOrganizerWrite(db:D1Database,owner:string,input:Record<string,unknown>,now:number){
 keys(input,['id']);
 const id=text(input.id,40,false)!;
 const audit=await one<{entry_id:string;created_at:number;undone_at:number|null}>(db,'SELECT entry_id,created_at,undone_at FROM library_organizer_audits WHERE id=? AND owner_id=?',[id,owner]);
 if(!audit)fail('NOT_FOUND',404);
 if(audit.undone_at)return {result:{restored:0,publicRestored:0},statements:[]};
 const entryId=audit.entry_id;
 const fields=await read<AuditField>(db,statement('SELECT * FROM library_organizer_audit_fields WHERE audit_id=?',id));
 const current=await currentBook(db,owner,entryId,true);
 const published=await publicBook(db,owner,entryId,true);
 const restored:Change[]=[];
 let publicRestored=0;
 for(const field of fields){
  const key=field.field;
  if(field.active&&JSON.stringify(current[key])===field.after_value)restored.push({field:key,before:current[key],after:JSON.parse(field.before_value)});
  if(published&&JSON.stringify(published.book[key])===field.after_value){
   const automaticallyPublished=field.public_active&&published.row.id===field.publication_id&&field.public_before;
   const manuallyPublished=field.publication_id===null&&field.active&&published.row.published_at>=audit.created_at&&
    published.book.title===current.book.title&&published.book.author===current.book.author&&
    (published.book.isbn||null)===(current.book.isbn||null)&&(key==='intro'||published.fields.includes(key));
   if(automaticallyPublished||manuallyPublished){
    const before=automaticallyPublished?JSON.parse(automaticallyPublished) as {present:boolean;value:Value}:
     {present:true,value:JSON.parse(field.before_value) as Value};
    if(before.present)published.book[key]=before.value;else delete published.book[key];
    publicRestored++;
   }
  }
 }
 const statements=bookUpdates(owner,entryId,restored,now);
 if(published&&publicRestored)statements.push(publicUpdate(owner,published));
 statements.push(statement('UPDATE library_organizer_audits SET undone_at=? WHERE owner_id=? AND id=?',now,owner,id),
  statement('UPDATE library_organizer_audit_fields SET active=0,public_active=0 WHERE audit_id=?',id));
 return {result:{restored:restored.length,publicRestored},statements};
}

export async function setOrganizerLocks(db:D1Database,owner:string,input:Record<string,unknown>){
 keys(input,['entryId','locked']);
 const entryId=text(input.entryId,100,false)!;
 if(!Array.isArray(input.locked)||input.locked.some(value=>!organizerFields.includes(value)))fail('INVALID_INPUT');
 const locked=[...new Set(input.locked as OrganizerField[])];
 await currentBook(db,owner,entryId);
 return {result:{locked},statements:[
  statement('DELETE FROM library_organizer_field_locks WHERE owner_id=? AND entry_id=?',owner,entryId),
  ...locked.map(field=>statement('INSERT INTO library_organizer_field_locks(owner_id,entry_id,field) VALUES(?,?,?)',owner,entryId,field))
 ]};
}

export async function withdrawOrganizerSource(db:D1Database,owner:string,input:Record<string,unknown>,now:number){
 keys(input,['id','url']);
 const id=text(input.id,40,false)!,url=text(input.url,800,false)!;
 const exists=await one(db,`SELECT 1 FROM library_organizer_audits a JOIN json_each(a.evidence,'$.sources') s
  WHERE a.id=? AND a.owner_id=? AND json_extract(s.value,'$.url')=? AND json_extract(s.value,'$.license')='public-display-permitted'`,[id,owner,url]);
 if(!exists)fail('NOT_FOUND',404);
 return {result:{withdrawn:true},statements:[
  statement('INSERT OR IGNORE INTO library_organizer_revoked_sources(owner_id,url,revoked_at) VALUES(?,?,?)',owner,url,now),
  statement('UPDATE library_publications SET revision=revision+1 WHERE owner_id=?',owner)
 ]};
}
