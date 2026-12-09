import {libraryAvatar} from '../../../lib/library/avatar';
import type {Actor} from '../protocol';
import type {LibraryBook,LibraryOverview,LibraryProfile} from '../../../lib/library/models';
import {read,one,version,statement} from '../db';
import {SHELF_SELECT,shelfItem,type ShelfRow} from '../shelf/shelf-store';
import {detailsRow} from './metadata';
import {libraryStats} from '../../../lib/library/stats';
import {record,keys,text,url,revision} from './validation';
import {fail} from '../errors';
export async function overview(db:D1Database,actor:Actor):Promise<LibraryOverview>{
 const rows=await read<ShelfRow>(db,{sql:`${SHELF_SELECT} WHERE e.user_id=? AND e.hidden=0 ORDER BY e.added_at DESC,e.id`,params:[actor.userId]}),details=await read<Record<string,unknown>>(db,{sql:'SELECT * FROM library_entry_details WHERE owner_id=?',params:[actor.userId]}),map=new Map(details.map(d=>[d.entry_id,d]));
 const books:LibraryBook[]=rows.map(r=>({...shelfItem(r),details:detailsRow(map.get(r.id)??null)}));const counts=await read<{kind:string;n:number}>(db,{sql:'SELECT kind,COUNT(*) n FROM library_content_items WHERE owner_id=? GROUP BY kind',params:[actor.userId]});
 return {books,counts:{books:books.length,want:books.filter(b=>b.status==='want').length,reading:books.filter(b=>b.status==='reading').length,read:books.filter(b=>b.status==='read').length,articles:counts.find(r=>r.kind==='article')?.n||0,newsletters:counts.find(r=>r.kind==='newsletter')?.n||0},stats:libraryStats(books),revision:await version(db,'business')};
}
export async function profile(db:D1Database,actor:Actor):Promise<LibraryProfile>{
 const row=await one<{display_title:string;bio:string;links_json:string;avatar_data:string|null;revision:number}>(db,
  'SELECT p.*,a.avatar_data FROM library_profiles p LEFT JOIN library_profile_avatars a ON a.owner_id=p.owner_id WHERE p.owner_id=?',[actor.userId]);
 return row?{displayTitle:row.display_title,bio:row.bio,links:JSON.parse(row.links_json),avatar:libraryAvatar(row.avatar_data)||null,revision:row.revision}
  :{displayTitle:'',bio:'',links:[],avatar:null,revision:0};
}
export async function profileChange(db:D1Database,actor:Actor,input:unknown){
 const value=record(input);keys(value,['expectedRevision','displayTitle','bio','links','avatar']);
 const old=await profile(db,actor);revision(value.expectedRevision,old.revision);
 const displayTitle=text(value.displayTitle,120)||'',bio=text(value.bio,1000)||'';
 if(!Array.isArray(value.links)||value.links.length>5)fail('INVALID_INPUT');
 const links=value.links.map(link=>url(link));if(links.some(link=>!link))fail('INVALID_INPUT');
 const avatar=value.avatar===undefined?old.avatar||null:value.avatar===null?null:libraryAvatar(value.avatar);
 if(avatar===undefined)fail('INVALID_INPUT');
 const result={displayTitle,bio,links:links as string[],avatar,revision:old.revision+1};
 const profileUpdate=statement(`INSERT INTO library_profiles(owner_id,display_title,bio,links_json,revision)
  VALUES(?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET display_title=excluded.display_title,bio=excluded.bio,
  links_json=excluded.links_json,revision=excluded.revision`,actor.userId,displayTitle,bio,JSON.stringify(links),result.revision);
 const avatarUpdate=avatar
  ?statement('INSERT INTO library_profile_avatars(owner_id,avatar_data) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET avatar_data=excluded.avatar_data',actor.userId,avatar)
  :statement('DELETE FROM library_profile_avatars WHERE owner_id=?',actor.userId);
 return {result,statement:profileUpdate,avatarStatement:avatarUpdate};
}
