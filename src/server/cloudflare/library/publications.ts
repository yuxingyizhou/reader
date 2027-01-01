import {highlights} from './notes';
import {storedCategory} from '../../../lib/bookshelf/categories';
import {serveCover,coverStates} from '../book-covers/images';
import {publicStars,sanitizeStars,sourceKey} from './public-stars';
import {sha256Hex} from '../../../lib/digest';
import {libraryAvatar} from '../../../lib/library/avatar';
import type {Actor} from '../protocol';
import type {LibraryBook,LibraryContentItem,LibraryExhibition,LibraryPublication,PublicationScope,PublicationSelection,PublicLibrary,PublicField,PublicLibraryBook,PublicLibraryContent} from '../../../lib/library/models';
import {one,read,statement} from '../db';
import {fail} from '../errors';
import {omitRestrictedIntroductions} from './organizer/book-organizer-rights';
import {overview,profile} from './insights';
import {contentRow,ownContent} from './content-items';
import {record,keys,revision,text} from './validation';

function exhibitions(input:unknown):LibraryExhibition[]{
 if(!Array.isArray(input)||input.length>12)fail('INVALID_INPUT');
 const ids=new Set<string>();
 return input.map(raw=>{
  const item=record(raw);keys(item,['id','title','books']);
  const id=text(item.id,36,false)!;
  if(!/^[a-f0-9-]{36}$/.test(id)||ids.has(id)||!Array.isArray(item.books)||item.books.length<1||item.books.length>24)fail('INVALID_INPUT');
  ids.add(id);
  const entries=new Set<string>();
  const books=item.books.map(rawBook=>{
   const book=record(rawBook);keys(book,['entryId','note']);
   const entryId=text(book.entryId,100,false)!;
   if(entries.has(entryId))fail('INVALID_INPUT');
   entries.add(entryId);
   return {entryId,note:text(book.note,200)||''};
  });
  return {id,title:text(item.title,80,false)!,books};
 });
}

function retainExhibitBooks(lists:LibraryExhibition[]|undefined,ids:string[]) {
 const allowed=new Set(ids);
 return (lists||[]).map(list=>({...list,books:list.books.filter(book=>allowed.has(book.entryId))})).filter(list=>list.books.length>0);
}
const additions=['bookStatus','bookRating','rssStarred','notes'] as const;
function scope(input:unknown):PublicationScope {
 const value=record(input);
 keys(value,['articles','subscriptions','reading','epubCovers',...additions]);
 for(const key of additions)if(value[key]!==undefined&&typeof value[key]!=='boolean')fail('INVALID_INPUT');
 if(value.epubCovers!==undefined&&typeof value.epubCovers!=='boolean')fail('INVALID_INPUT');
 if(typeof value.articles!=='boolean'||typeof value.subscriptions!=='boolean'||typeof value.reading!=='boolean')fail('INVALID_INPUT');
 return {...Object.fromEntries(additions.filter(k=>value[k]===true).map(k=>[k,true])),...(value.epubCovers===true?{epubCovers:true}:{}),articles:value.articles,subscriptions:value.subscriptions,reading:value.reading};
}

function selection(input:unknown,stored=false):PublicationSelection {
 const value=record(input);
 keys(value,stored?['entryIds','contentIds','fields','includeProfile','scope','exhibitions']:['entryIds','contentIds','fields','includeProfile','expectedRevision','confirmed']);
 const publicationScope=stored&&value.scope!==undefined?scope(value.scope):undefined;
 function ids(list:unknown):string[]{
  if(!Array.isArray(list)||(!publicationScope&&list.length>1000)||list.some(id=>typeof id!=='string'||id.length>100))fail('INVALID_INPUT');
  return [...new Set(list as string[])];
 }
 if(!Array.isArray(value.fields)||value.fields.some(field=>!['rating','category','tags','status','completedDate'].includes(String(field))))fail('INVALID_INPUT');
 if(value.includeProfile!==undefined&&typeof value.includeProfile!=='boolean')fail('INVALID_INPUT');
 const fields=[...new Set((value.fields as PublicField[]).filter(field=>['rating','category','tags'].includes(field)))];
 return {entryIds:ids(value.entryIds),contentIds:ids(value.contentIds),fields,includeProfile:value.includeProfile===true,...(publicationScope?{scope:publicationScope}:{}),...(stored&&value.exhibitions!==undefined?{exhibitions:exhibitions(value.exhibitions)}:{})};
}

export async function publication(db:D1Database,actor:Actor):Promise<LibraryPublication|null>{
 const row=await one<Record<string,unknown>>(db,'SELECT * FROM library_publications WHERE owner_id=?',[actor.userId]);
 if(!row)return null;
 const config=selection(JSON.parse(String(row.selection_json)),true);
 return {slug:String(row.slug),enabled:!!row.enabled,revision:Number(row.revision),snapshot:sanitizePublicLibrary(JSON.parse(String(row.snapshot_json)),config.scope?.reading===true,config.scope?.bookRating===true||(!config.scope&&config.fields.includes('rating')),config.scope),selection:config,publishedAt:Number(row.published_at)};
}

function publicProfile({displayTitle,bio,links,avatar}:import('../../../lib/library/models').PublicLibraryProfile){
 return {displayTitle,bio,links,...(avatar?{avatar}:{})};
}

function publicBook(book:LibraryBook,fields:PublicField[]):PublicLibraryBook {
 const result:PublicLibraryBook={title:book.title,author:book.author,intro:book.introSource==="epub"?null:book.intro,isbn:book.isbn,pages:book.details.pages,publicationYear:book.details.publicationYear};
 for(const field of fields)Object.assign(result,{[field]:book.details[field]});
 return result;
}

function publicContent(item:LibraryContentItem,fields:PublicField[]):PublicLibraryContent {
 const result:PublicLibraryContent={kind:item.kind,title:item.title,author:item.author};
 if(fields.includes('category'))result.category=item.category;
 if(fields.includes('tags'))result.tags=item.tags;
 return result;
}

export async function previewPublication(db:D1Database,actor:Actor,input:unknown):Promise<PublicLibrary>{
 if(record(input).ownerPreview===true){
  const current=await publication(db,actor);
  const {snapshot}=await scopedPublication(db,actor,current?.selection.scope??{articles:false,subscriptions:false,reading:false},true,true,current?.enabled?current.slug:undefined);
  return snapshot;
 }
 const config=selection(input),all=await overview(db,actor),byId=new Map(all.books.map(book=>[book.id,book]));
 const books=await omitRestrictedIntroductions(db,actor.userId,config.entryIds.map(id=>{const book=byId.get(id);if(!book)fail('FORBIDDEN',403);return publicBook(book,config.fields);}),config.entryIds);
 const content:PublicLibraryContent[]=[];
 for(const id of config.contentIds)content.push(publicContent(await ownContent(db,actor,id),config.fields));
 const display=config.includeProfile?await profile(db,actor):undefined;
 return {version:1,...(display?{profile:publicProfile(display)}:{}),books,content};
}

async function scopedPublication(db:D1Database,actor:Actor,config:PublicationScope,enabled:boolean,preview=false,liveSlug?:string){
 const fields:PublicField[]=['category','tags'];
 const selection:PublicationSelection={scope:config,entryIds:[],contentIds:[],fields,includeProfile:true};
 const snapshot:PublicLibrary={version:1,books:[],content:[]};
 if(!enabled)return {selection,snapshot};
 const [library,display,rows]=await Promise.all([
  overview(db,actor),profile(db,actor),
  read<Record<string,unknown>>(db,statement("SELECT * FROM library_content_items WHERE owner_id=? AND ((?=1 AND kind='article') OR (?=1 AND kind='newsletter')) ORDER BY saved_at DESC,id",actor.userId,Number(config.articles),Number(config.subscriptions)))
 ]);
 selection.entryIds=library.books.map(book=>book.id);
 selection.contentIds=rows.map(row=>String(row.id));
 if(display.displayTitle||display.bio||display.links.length||display.avatar)snapshot.profile=publicProfile(display);
 snapshot.books=await omitRestrictedIntroductions(db,actor.userId,library.books.map(book=>publicBook(book,fields)),selection.entryIds);
 snapshot.books.forEach((book,i)=>{
  const original=library.books[i],rating=original.details.rating;
  if(config.bookStatus)book.status=original.status;
  if(config.bookRating&&rating&&Number.isInteger(rating)&&rating>=1&&rating<=5)book.rating=rating;
 });
 if(preview&&config.notes)snapshot.highlights=await highlights(db,actor.userId,selection.entryIds);
 if(config.rssStarred)snapshot.starred=await publicStars(db,actor);
 if(preview){
  await Promise.all(snapshot.books.map(async(book,i)=>{
   book.coverUrl=library.books[i].localCoverUrl??undefined;
   book.publicId=(await sha256Hex(JSON.stringify([liveSlug??'preview',selection.entryIds[i]]))).slice(0,32);
  }));
 }
 snapshot.content=await Promise.all(rows.map(async row=>{
  const item=publicContent(contentRow(row),fields);
  if(config.rssStarred&&item.kind==='newsletter')item.source=await sourceKey(String(row.id));
  return item;
 }));
 if(config.reading){
  snapshot.reading={
   fiveStarBookIndexes:library.books.flatMap((book,index)=>book.details.rating===5&&(!config.bookStatus||!config.bookRating||book.status==='read')?[index]:[]),
   years:library.stats.byYear.map(({year,count})=>({year,count})),
  };
 }
 return {selection,snapshot};
}

export async function publicationChange(db:D1Database,actor:Actor,action:string,input:unknown,now:number){
 const value=record(input),previous=await publication(db,actor);
 revision(value.expectedRevision,previous?.revision||0);
 if(action==='publication.exhibitions'){
  keys(value,['exhibitions','expectedRevision']);
  if(!previous?.enabled)fail('PUBLICATION_REQUIRED',409);
  const lists=exhibitions(value.exhibitions);
  const allowed=new Set(previous.selection.entryIds);
  if(lists.some(list=>list.books.some(book=>!allowed.has(book.entryId))))fail('FORBIDDEN',403);
  const config={...previous.selection,exhibitions:lists};
  return {result:{...previous,selection:config,revision:previous.revision+1},statement:statement(
   'UPDATE library_publications SET selection_json=?,revision=revision+1 WHERE owner_id=?',JSON.stringify(config),actor.userId)};
 }
 if(action==='publication.toggle'){
  keys(value,['enabled','expectedRevision','confirmed']);
  if(typeof value.enabled!=='boolean'||!previous)fail('INVALID_INPUT');
  if(value.enabled&&value.confirmed!==true)fail('PUBLICATION_CONFIRMATION_REQUIRED');
  if(value.enabled&&previous.selection.scope)fail('INVALID_INPUT');
  return {result:{...previous,enabled:value.enabled,revision:previous.revision+1},statement:statement('UPDATE library_publications SET enabled=?,revision=revision+1 WHERE owner_id=?',value.enabled?1:0,actor.userId)};
 }
 if(action==='publication.revoke'){
  keys(value,['expectedRevision']);
  return {result:{ok:true},statement:statement('UPDATE library_publications SET enabled=0,revision=revision+1 WHERE owner_id=?',actor.userId)};
 }
 let enabled=true,config:PublicationSelection,snapshot:PublicLibrary;
 if(value.scope!==undefined){
  keys(value,['enabled','scope','expectedRevision','confirmed']);
  if(typeof value.enabled!=='boolean')fail('INVALID_INPUT');
  enabled=value.enabled;
  if(enabled&&value.confirmed!==true)fail('PUBLICATION_CONFIRMATION_REQUIRED');
  ({selection:config,snapshot}=await scopedPublication(db,actor,scope(value.scope),enabled));
  if(previous?.selection.exhibitions)config.exhibitions=enabled?
   retainExhibitBooks(previous.selection.exhibitions,config.entryIds):previous.selection.exhibitions;
 }else{
  if(value.confirmed!==true)fail('PUBLICATION_CONFIRMATION_REQUIRED');
  config=selection(value);
  snapshot=await previewPublication(db,actor,value);
 }
 const slug=previous?.slug||crypto.randomUUID();
 const result:LibraryPublication={slug,enabled,revision:(previous?.revision||0)+1,snapshot,selection:config,publishedAt:enabled?now:previous?.publishedAt||0};
 return {result,statement:statement(`INSERT INTO library_publications(owner_id,id,slug,enabled,revision,snapshot_json,selection_json,published_at)
  VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET enabled=excluded.enabled,revision=excluded.revision,
  snapshot_json=excluded.snapshot_json,selection_json=excluded.selection_json,published_at=excluded.published_at`,
  actor.userId,crypto.randomUUID(),slug,Number(enabled),result.revision,JSON.stringify(snapshot),JSON.stringify(config),result.publishedAt)};
}
// 读取公开快照时重新筛选允许公开的字段，旧快照也走同样的规则。
export function sanitizePublicLibrary(value:unknown,includeReading=false,includeRating=false,access?:PublicationScope):PublicLibrary {const v=record(value);const books=(Array.isArray(v.books)?v.books:[]).map(raw=>{const b=record(raw),out:PublicLibraryBook={title:typeof b.title==='string'?b.title:'',author:typeof b.author==='string'?b.author:''};for(const key of ['intro','isbn','category'] as const)if(typeof b[key]==='string'||b[key]===null)out[key]=b[key] as string|null;if('category' in out)out.category=storedCategory(out.category);for(const key of ['pages','publicationYear'] as const)if(typeof b[key]==='number'||b[key]===null)out[key]=b[key] as number|null;if(includeRating&&typeof b.rating==='number'&&Number.isInteger(b.rating)&&b.rating>=1&&b.rating<=5)out.rating=b.rating;if(access?.bookStatus&&(b.status==='want'||b.status==='reading'||b.status==='read'))out.status=b.status;if(Array.isArray(b.tags))out.tags=b.tags.filter((t):t is string=>typeof t==='string');return out;});const content=(Array.isArray(v.content)?v.content:[]).map(raw=>{const c=record(raw),out:PublicLibraryContent={kind:c.kind==='newsletter'?'newsletter':'article',title:typeof c.title==='string'?c.title:'',author:typeof c.author==='string'?c.author:null};if(typeof c.category==='string'||c.category===null)out.category=c.category as string|null;if(access?.rssStarred&&typeof c.source==='string'&&/^[a-f0-9]{24}$/.test(c.source))out.source=c.source;if(Array.isArray(c.tags))out.tags=c.tags.filter((t):t is string=>typeof t==='string');return out;});let profile:PublicLibrary['profile'];if(v.profile&&typeof v.profile==='object'){const p=record(v.profile),avatar=libraryAvatar(p.avatar);profile={...(avatar?{avatar}:{}),displayTitle:typeof p.displayTitle==='string'?p.displayTitle:'',bio:typeof p.bio==='string'?p.bio:'',links:Array.isArray(p.links)?p.links.filter((x):x is string=>typeof x==='string'&&/^https?:\/\//.test(x)):[]};}let reading:PublicLibrary['reading'];
 if(includeReading&&v.reading&&typeof v.reading==='object'){
  const summary=record(v.reading);
  const indexes=Array.isArray(summary.fiveStarBookIndexes)?summary.fiveStarBookIndexes:[];
  const years=Array.isArray(summary.years)?summary.years:[];
  reading={
   fiveStarBookIndexes:[...new Set(indexes.filter((index):index is number=>typeof index==='number'&&Number.isSafeInteger(index)&&index>=0&&index<books.length))],
   years:years.flatMap(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return [];
    const {year,count}=record(item);
    return typeof year==='number'&&Number.isSafeInteger(year)&&year>=1&&year<=9999&&typeof count==='number'&&Number.isSafeInteger(count)&&count>0?[{year,count}]:[];
   }),
  };
 }
 return {version:1,...(profile?{profile}:{}),books,content,...(access?.rssStarred?{starred:sanitizeStars(v.starred)}:{}),...(reading?{reading}:{})};
}
export async function publicLibrary(db:D1Database,slug:string):Promise<PublicLibrary>{
 const row=await one<{owner_id:string;snapshot_json:string;selection_json:string;revision:number;recommendation_enabled:number}>(db,
  'SELECT p.owner_id,p.snapshot_json,p.selection_json,p.revision,COALESCE(j.enabled=1 AND j.public_enabled=1 AND j.credential IS NOT NULL,0) recommendation_enabled FROM library_publications p JOIN user u ON u.id=p.owner_id LEFT JOIN library_jev_settings j ON j.owner_id=p.owner_id WHERE p.slug=? AND p.enabled=1 AND COALESCE(u.banned,0)=0',[slug]);
 if(!row)fail('NOT_FOUND',404);
 const config=selection(JSON.parse(row.selection_json),true);
 const result=sanitizePublicLibrary(JSON.parse(row.snapshot_json),config.scope?.reading===true,config.scope?.bookRating===true||(!config.scope&&config.fields.includes('rating')),config.scope);
 if(config.scope?.notes)result.highlights=await highlights(db,row.owner_id,config.entryIds);
 result.books=await omitRestrictedIntroductions(db,row.owner_id,result.books,config.entryIds);
 const ids=new Map<string,string>();
 const books=await Promise.all(result.books.map(async(book,index)=>{
  const entryId=config.entryIds[index];
  const coverUrl=`/api/public/library/${slug}/covers/${index}`;
  if(!entryId)return {...book,coverUrl};
  const publicId=(await sha256Hex(JSON.stringify([slug,entryId]))).slice(0,32);
  ids.set(entryId,publicId);
  return {...book,publicId,coverUrl};
 }));
 const lists=retainExhibitBooks(config.exhibitions,[...ids.keys()]).map(list=>({
  id:list.id,title:list.title,books:list.books.map(book=>({bookId:ids.get(book.entryId)!,note:book.note}))
 }));
 return {...result,publicationRevision:row.revision,recommendationEnabled:!!row.recommendation_enabled,books,...(lists.length?{exhibitions:lists}:{})};
}
async function publishedEntries(db:D1Database,slug:string){
 const row=await one<{owner_id:string;revision:number;selection_json:string}>(db,
  'SELECT p.owner_id,p.revision,p.selection_json FROM library_publications p JOIN user u ON u.id=p.owner_id WHERE p.slug=? AND p.enabled=1 AND COALESCE(u.banned,0)=0',[slug]);
 if(!row)fail('NOT_FOUND',404);
 const config=selection(JSON.parse(row.selection_json),true);
 return {owner:row.owner_id,revision:row.revision,ids:config.entryIds,embedded:config.scope?.epubCovers===true};
}

export async function publicCoverStates(db:D1Database,slug:string,indexes:string[]){
 const pub=await publishedEntries(db,slug);
 const ids=indexes.map(i=>pub.ids[Number(i)]||'');
 return coverStates(db,pub.owner,ids,pub.embedded);
}

export async function publicCover(env:import('../env').Env,slug:string,index:number,request:Request){
 if(!env.READER_FILES||index<0||!Number.isSafeInteger(index))fail('NOT_FOUND',404);
 const pub=await publishedEntries(env.DB,slug),id=pub.ids[index];
 if(!id)fail('NOT_FOUND',404);
 const current=()=>one<{object_key:string;mime:string;generation:number}>(env.DB,
  `SELECT c.object_key,c.mime,c.generation FROM library_publications p
   JOIN user u ON u.id=p.owner_id JOIN shelf_entries e ON e.user_id=p.owner_id
   JOIN book_covers c ON c.entry_id=e.id
   WHERE p.slug=? AND p.owner_id=? AND p.revision=? AND p.enabled=1 AND COALESCE(u.banned,0)=0
   AND e.id=? AND e.hidden=0 AND c.state='ready' AND (c.epub_embedded=0 OR ?=1)`,
  [slug,pub.owner,pub.revision,id,Number(pub.embedded)]);
 return serveCover(env.READER_FILES,request,current);
}
