import {MIN_READING_SECONDS} from '../../../lib/reading-policy';
import {validateImportDetails} from '../library/import-details';
import {localCoverUrl} from '../../../lib/bookshelf/cover-image';
import type {Actor} from '../protocol';
import type {ShelfMetadata,ShelfItem,ShelfSource,ShelfStatus,ImportCandidate} from '../../../lib/bookshelf/types';
import {safeCoverUrl,safeSourceUrl} from '../../../lib/bookshelf/urls';
import {normalizeCandidate,validIsbn} from '../../../lib/bookshelf/normalize';
import {read,one} from '../db';
import {fail} from '../errors';
import {iso} from '../clock';
import {openLibraryKeys,readOpenLibraryFields,type OpenLibraryFields} from '../../../lib/bookshelf/open-library';
export const SOURCES=['manual','file','goodreads','weread','site'] as const;
const metadataKeys=['title','author','isbn','coverUrl','intro','sourceUrl',...openLibraryKeys];
export function metadataInput(value:unknown):ShelfMetadata{
 if(!value||typeof value!=='object'||Array.isArray(value))fail('INVALID_INPUT');const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>!metadataKeys.includes(k)))fail('INVALID_INPUT');
 const title=typeof v.title==='string'?v.title.trim():'',author=typeof v.author==='string'?v.author.trim():'';
 if(!title||!author||Array.from(title).length>120||Array.from(author).length>100)fail('INVALID_INPUT');
 const isbn=v.isbn===null||v.isbn===undefined||v.isbn===''?null:typeof v.isbn==='string'?v.isbn.replace(/[\s-]/g,'').toUpperCase():'';
 if(isbn!==null&&!validIsbn(isbn))fail('INVALID_INPUT');
 const intro=v.intro===null||v.intro===undefined||v.intro===''?null:typeof v.intro==='string'?v.intro.trim():'';
 if(intro!==null&&(!intro||Array.from(intro).length>4000))fail('INVALID_INPUT');
 if(v.coverUrl!==null&&v.coverUrl!==undefined&&!safeCoverUrl(v.coverUrl)||v.sourceUrl!==null&&v.sourceUrl!==undefined&&!safeSourceUrl(v.sourceUrl))fail('INVALID_INPUT');
 let library:OpenLibraryFields;try{library=readOpenLibraryFields(v);}catch{fail('INVALID_INPUT');}
 return {...library,title,author,isbn,intro,coverUrl:safeCoverUrl(v.coverUrl),sourceUrl:safeSourceUrl(v.sourceUrl)};
}
export function shelfIdentity(m:ShelfMetadata){return JSON.stringify([m.title.toLowerCase().replace(/\s+/g,''),m.author.toLowerCase().replace(/\s+/g,''),m.isbn]);}
export function statusInput(value:unknown):ShelfStatus{if(!['want','reading','read'].includes(String(value)))fail('INVALID_INPUT');return value as ShelfStatus;}
export function candidateInput(value:unknown):ImportCandidate{
 if(!value||typeof value!=='object'||Array.isArray(value))fail('INVALID_INPUT');const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>![...metadataKeys,'rowId','provider','externalId','status','externalReadAt','externalProgress','sourcePrivate','issues','libraryDetails'].includes(k)))fail('INVALID_INPUT');
 if(typeof v.rowId!=='string'||!v.rowId||v.rowId.length>200||typeof v.externalId!=='string'||!v.externalId||v.externalId.length>200||!SOURCES.includes(v.provider as ShelfSource))fail('INVALID_INPUT');
 const m=metadataInput(Object.fromEntries(metadataKeys.filter(k=>k in v).map(k=>[k,v[k]??null])));
 if(v.status!==null&&v.status!==undefined)statusInput(v.status);
 if(v.externalProgress!==null&&v.externalProgress!==undefined&&(typeof v.externalProgress!=='number'||!Number.isFinite(v.externalProgress)||v.externalProgress<0||v.externalProgress>100))fail('INVALID_INPUT');
 if(v.externalReadAt!==null&&v.externalReadAt!==undefined&&(typeof v.externalReadAt!=='string'||!Number.isFinite(Date.parse(v.externalReadAt))))fail('INVALID_INPUT');
 if(typeof v.sourcePrivate!=='boolean')fail('INVALID_INPUT');
 const c=normalizeCandidate({...v,...m},v.provider as ShelfSource,0);if(c.issues.length)fail('INVALID_INPUT');return {...c,rowId:v.rowId,...(v.libraryDetails!==undefined?{libraryDetails:validateImportDetails(v.libraryDetails)}:{})};
}
export type ShelfRow={intro_locked?:number;epub_intro?:string|null;cover_state?:string;cover_generation?:number;private_book?:number;id:string;user_id:string;book_id:string|null;metadata:string;identity_key:string;status:ShelfStatus;source:ShelfSource;hidden:number;added_at:number;external_read_at:number|null;seconds:number;amber:number|null;last_read:number|null;external_progress:number|null;external_seconds?:number;external_amber?:number|null};
export const SHELF_SELECT=`SELECT e.*,EXISTS(SELECT 1 FROM library_organizer_field_locks l WHERE l.owner_id=e.user_id AND l.entry_id=e.id AND l.field='intro') AS intro_locked,(SELECT state FROM book_covers WHERE entry_id=e.id) AS cover_state,(SELECT generation FROM book_covers WHERE entry_id=e.id) AS cover_generation,EXISTS(SELECT 1 FROM private_books p WHERE p.book_id=e.book_id) AS private_book,COALESCE(t.seconds,0) AS seconds,a.created_at AS amber,(SELECT MAX(started_at) FROM reading_visits WHERE user_id=e.user_id AND book_id=e.book_id AND seconds>=${MIN_READING_SECONDS}) AS last_read,(SELECT MAX(COALESCE(p.progress,s.external_progress)) FROM shelf_sources s LEFT JOIN weread_book_progress p ON p.user_id=s.user_id AND p.external_id=s.external_id AND s.provider='weread' WHERE s.entry_id=e.id AND s.user_id=e.user_id) AS external_progress,(SELECT COALESCE(MAX(seconds),0) FROM weread_book_progress WHERE user_id=e.user_id AND entry_id=e.id) AS external_seconds,(SELECT MIN(amber_at) FROM weread_book_progress WHERE user_id=e.user_id AND entry_id=e.id AND seconds>=18000) AS external_amber FROM shelf_entries e LEFT JOIN book_totals t ON t.user_id=e.user_id AND t.book_id=e.book_id LEFT JOIN ambers a ON a.user_id=e.user_id AND a.book_id=e.book_id`;
export function shelfItem(r:ShelfRow):ShelfItem{
 const last=Math.max(r.last_read??0,r.external_read_at??0);
 const amber=[r.amber,r.external_amber].filter((t):t is number=>t!=null),external=r.external_seconds||0;
 const metadata=JSON.parse(r.metadata);
 // Read-through migration preserves the private source and explicit deletions.
 const inherited=r.epub_intro&&(metadata.intro===r.epub_intro||(!metadata.intro&&!r.intro_locked));
 return {...metadata,...(inherited?{intro:r.epub_intro,introSource:'epub' as const}:{}),...(r.epub_intro?{epubIntro:r.epub_intro}:{}),id:r.id,bookId:r.book_id,localCoverUrl:localCoverUrl(r.id,r.cover_state||'queued',r.cover_generation||1),...(r.private_book?{privateBook:true}:{}),status:r.status,source:r.source,hidden:!!r.hidden,addedAt:iso(r.added_at),lastReadAt:last?iso(last):null,seconds:r.seconds,externalSeconds:external,amberSeconds:Math.max(r.seconds,external),amberCreatedAt:amber.length?iso(Math.min(...amber)):null,externalProgress:r.external_progress};
}
export async function ownEntry(db:D1Database,actor:Actor,id:unknown){if(typeof id!=='string')fail('INVALID_INPUT');const r=await one<ShelfRow>(db,`${SHELF_SELECT} WHERE e.id=? AND e.user_id=?`,[id,actor.userId]);if(!r)fail('FORBIDDEN',403);return r;}
export async function allEntries(db:D1Database,actor:Actor){return read<ShelfRow>(db,{sql:`${SHELF_SELECT} WHERE e.user_id=?`,params:[actor.userId]});}
export function checkLinkedMetadata(row:ShelfRow,m:ShelfMetadata){const old=JSON.parse(row.metadata) as ShelfMetadata;if(row.book_id&&(m.title!==old.title||m.author!==old.author))fail('BOOK_IDENTITY_LOCKED',409);}
