import {read,statement} from '../../db';

export async function omitRestrictedIntroductions<T extends {intro?:string|null}>(db:D1Database,owner:string,books:T[],entryIds:string[],audience:'public'|'model'='public') {
 const rows=await read<{entry_id:string;url:string;after_value:string}>(db,statement(`
  SELECT DISTINCT a.entry_id,json_extract(s.value,'$.url') url,f.after_value
  FROM library_organizer_audits a
  JOIN library_organizer_audit_fields f ON f.audit_id=a.id AND f.field='intro'
  JOIN json_each(a.evidence,'$.sources') s
  WHERE a.owner_id=? AND json_extract(s.value,'$.license')='public-display-permitted'
  AND (?='model' OR json_extract(s.value,'$.expiresAt')<=? OR EXISTS (SELECT 1 FROM library_organizer_revoked_sources r
   WHERE r.owner_id=a.owner_id AND r.url=json_extract(s.value,'$.url')))`,owner,audience,Date.now()));
 if(!rows.length)return books;
 const byEntry=new Map<string,typeof rows>();
 for(const row of rows){
  const sources=byEntry.get(row.entry_id)||[];
  sources.push(row);byEntry.set(row.entry_id,sources);
 }
 return books.map((book,index)=>{
  const intro=book.intro;
  if(!intro||!byEntry.get(entryIds[index])?.some(row=>{
   const applied=JSON.parse(row.after_value) as string;
   const original=applied.split('\n\n来源及署名：')[0];
   return intro===applied||intro===original||intro.includes('\n'+row.url)||(original.length>=30&&intro.includes(original));
  }))return book;
  return {...book,intro:null};
 });
}
