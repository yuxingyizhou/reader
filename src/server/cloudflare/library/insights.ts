import type {Actor} from '../protocol';
import type {LibraryBook,LibraryOverview,LibraryProfile} from '../../../lib/library/models';
import {read,one,version,statement} from '../db';
import {SHELF_SELECT,shelfItem,type ShelfRow} from '../shelf-store';
import {detailsRow} from './metadata';
import {libraryStats} from '../../../lib/library/stats';
import {record,keys,text,url,revision} from './validation';
import {fail} from '../errors';
export async function overview(db:D1Database,actor:Actor):Promise<LibraryOverview>{
 const rows=await read<ShelfRow>(db,{sql:`${SHELF_SELECT} WHERE e.user_id=? AND e.hidden=0 ORDER BY e.added_at DESC,e.id`,params:[actor.userId]}),details=await read<Record<string,unknown>>(db,{sql:'SELECT * FROM library_entry_details WHERE owner_id=?',params:[actor.userId]}),map=new Map(details.map(d=>[d.entry_id,d]));
 const books:LibraryBook[]=rows.map(r=>({...shelfItem(r),details:detailsRow(map.get(r.id)??null)}));const counts=await read<{kind:string;n:number}>(db,{sql:'SELECT kind,COUNT(*) n FROM library_content_items WHERE owner_id=? GROUP BY kind',params:[actor.userId]});
 return {books,counts:{books:books.length,want:books.filter(b=>b.status==='want').length,reading:books.filter(b=>b.status==='reading').length,read:books.filter(b=>b.status==='read').length,articles:counts.find(r=>r.kind==='article')?.n||0,newsletters:counts.find(r=>r.kind==='newsletter')?.n||0},stats:libraryStats(books),revision:await version(db,'business')};
}
export async function profile(db:D1Database,actor:Actor):Promise<LibraryProfile>{const r=await one<{display_title:string;bio:string;links_json:string;revision:number}>(db,'SELECT * FROM library_profiles WHERE owner_id=?',[actor.userId]);return r?{displayTitle:r.display_title,bio:r.bio,links:JSON.parse(r.links_json),revision:r.revision}:{displayTitle:'',bio:'',links:[],revision:0};}
export async function profileChange(db:D1Database,actor:Actor,input:unknown){const v=record(input);keys(v,['expectedRevision','displayTitle','bio','links']);const old=await profile(db,actor);revision(v.expectedRevision,old.revision);const title=text(v.displayTitle,120)||'',bio=text(v.bio,1000)||'';if(!Array.isArray(v.links)||v.links.length>5)fail('INVALID_INPUT');const links=v.links.map(l=>url(l));if(links.some(l=>!l))fail('INVALID_INPUT');const result={displayTitle:title,bio,links:links as string[],revision:old.revision+1};return {result,statement:statement('INSERT INTO library_profiles(owner_id,display_title,bio,links_json,revision) VALUES(?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET display_title=excluded.display_title,bio=excluded.bio,links_json=excluded.links_json,revision=excluded.revision',actor.userId,title,bio,JSON.stringify(links),result.revision)};}
