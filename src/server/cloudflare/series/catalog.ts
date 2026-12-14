import type {SeriesChapter,SeriesChoice,SeriesConnection,SeriesDetail,SeriesMediaKind,SeriesPreview,SeriesPreviewFile,SeriesPreviewGroup,SeriesProgress,SeriesSummary} from '../../../lib/series/types';
import {pairSeriesFiles} from '../../../lib/series/pairing';
import {sha256Hex} from '../../../lib/digest';
import type {Env} from '../env';
import type {Actor} from '../protocol';
import {one,read} from '../db';
import {fail} from '../errors';
import {openList,openListOrigins,seriesFolder} from './openlist';
import {openOpenList,sealOpenList} from './openlist-vault';

type CollectionRow={id:string;origin:string;folder:string;title:string;author:string;revision:number;credential:string};
type StoredMedia={chapter_id:string;kind:SeriesMediaKind;path:string;bytes:number;stamp:string|null;available:number;is_split:number};
type Draft={seriesId:string;revision:number;origin:string;folder:string;title:string;author:string;groups:SeriesPreviewGroup[]};
type ImportChapter={id:string;title:string;number:number|null;isSplit:0|1};
type ImportMedia=SeriesPreviewFile&{chapterId:string};

const liveSession='EXISTS(SELECT 1 FROM session WHERE id=? AND userId=? AND expiresAt>?)';

export function seriesText(value:unknown,max:number,empty=false){
 if(typeof value!=='string'||value.length>max||/[\0-\x1f\x7f]/.test(value)||!empty&&!value.trim())fail('INVALID_INPUT');
 return value.trim();
}

export function seriesCredentials(env:Env,input:Record<string,unknown>):SeriesConnection{
 const origin=seriesText(input.origin,240);
 if(!openListOrigins(env).includes(origin))fail('SERIES_ORIGIN_DISABLED',403);
 const username=seriesText(input.username,120);
 const password=input.password;
 if(typeof password!=='string'||!password||password.length>400||/[\0-\x1f\x7f]/.test(password)||username.includes(':'))fail('INVALID_INPUT');
 return {origin,username,password};
}

async function ownedSeries(db:D1Database,owner:string,id:string){
 const collection=await one<CollectionRow>(db,
  'SELECT s.*,c.credential FROM private_series s JOIN series_connections c USING(owner_id,origin) WHERE s.id=? AND s.owner_id=?',[id,owner]);
 if(!collection)fail('NOT_FOUND',404);
 return collection;
}

async function savedMedia(db:D1Database,series:string){
 return read<StoredMedia>(db,{sql:'SELECT m.*,c.is_split FROM series_media m JOIN series_chapters c ON c.id=m.chapter_id WHERE c.series_id=?',params:[series]});
}

export async function previewSeries(env:Env,actor:Actor,source:SeriesConnection|string,folder:string|null,signal:AbortSignal):Promise<SeriesPreview>{
 const owned=typeof source==='string'?await ownedSeries(env.DB,actor.userId,source):null;
 const origin=owned?.origin??(source as SeriesConnection).origin;
 const credential=owned?await openOpenList(env.AUTH_SECRET,actor.userId,origin,owned.credential):source as SeriesConnection;
 const root=owned?.folder??seriesFolder(folder);
 const id=(await sha256Hex(JSON.stringify([actor.userId,origin,root]))).slice(0,32);
 const existing=owned??await one<CollectionRow>(env.DB,'SELECT * FROM private_series WHERE id=? AND owner_id=?',[id,actor.userId]);
 const [{files},previous]=await Promise.all([
  openList(env,origin,credential).list(root,signal),existing?savedMedia(env.DB,id):Promise.resolve([])
 ]);
 if(!files.length&&!existing)fail('SERIES_EMPTY',422);
 const groups=pairSeriesFiles(files);
 const active=previous.filter(file=>file.available);
 const byPath=new Map(active.map(file=>[file.path,file]));
 const choices=active.length?byPath:new Map(previous.map(file=>[file.path,file]));
 const currentPaths=new Set(files.map(file=>file.path));
 for(const group of groups){
  const previousFiles=group.files.filter(file=>choices.has(file.path));
  if(previousFiles.some(file=>choices.get(file.path)?.is_split)){
   group.choice={split:true};continue;
  }
  if(group.choice)continue;
  const pdf=previousFiles.filter(file=>file.kind==='pdf'),audio=previousFiles.filter(file=>file.kind==='audio');
  if(previousFiles.length&&pdf.length<=1&&audio.length<=1){
   group.choice={pdf:pdf[0]?.path??null,audio:audio[0]?.path??null};
  }
 }
 const draft:Draft={seriesId:id,revision:existing?.revision??0,origin,folder:root,
  title:existing?.title??(root.split('/').at(-1)||'我的专栏').slice(0,120),author:existing?.author??'',groups};
 const payload=JSON.stringify(draft);
 if(new TextEncoder().encode(payload).length>280000)fail('SERIES_DIRECTORY_TOO_LARGE',413);
 const previewId=crypto.randomUUID(),now=Date.now();
 const sealed=await sealOpenList(env.AUTH_SECRET,actor.userId,origin,{username:credential.username,password:credential.password});
 const saved=await env.DB.prepare('INSERT INTO series_scan_previews(owner_id,id,payload,credential,expires_at) SELECT ?,?,?,?,? WHERE '+liveSession+
  ' ON CONFLICT(owner_id) DO UPDATE SET id=excluded.id,payload=excluded.payload,credential=excluded.credential,expires_at=excluded.expires_at')
  .bind(actor.userId,previewId,payload,sealed,now+20*60_000,actor.sessionId,actor.userId,now).run();
 if(!saved.meta.changes)fail('UNAUTHENTICATED',401);
 const changed=existing?{
  added:files.filter(file=>!byPath.has(file.path)).length,
  updated:files.filter(file=>{const old=byPath.get(file.path);return old&&(file.bytes!==old.bytes||file.stamp!==old.stamp);}).length,
  missing:active.filter(file=>!currentPaths.has(file.path)).length
 }:null;
 return {id:previewId,title:draft.title,author:draft.author,folder:root,groups,changed};
}

async function chapterRecords(draft:Draft,selections:Record<string,unknown>){
 const chapters:ImportChapter[]=[],media:ImportMedia[]=[];
 for(const group of draft.groups){
  const choice=Object.hasOwn(selections,group.key)?selections[group.key] as SeriesChoice|null:group.choice;
  if(!choice||typeof choice!=='object')fail('SERIES_CHOOSE_FILES',422);
  if('split' in choice){
   if(choice.split!==true)fail('INVALID_INPUT');
   for(const file of group.files){
    const id=(await sha256Hex(JSON.stringify([draft.seriesId,file.path]))).slice(0,32);
    chapters.push({id,title:file.name.replace(/\.(pdf|mp3)$/i,''),number:group.number,isSplit:1});
    media.push({...file,chapterId:id});
   }
   continue;
  }
  const pdf=group.files.find(file=>file.kind==='pdf'&&file.path===choice.pdf);
  const audio=group.files.find(file=>file.kind==='audio'&&file.path===choice.audio);
  if(choice.pdf!==null&&!pdf||choice.audio!==null&&!audio||!pdf&&!audio)fail('SERIES_CHOOSE_FILES',422);
  const id=(await sha256Hex(JSON.stringify([draft.seriesId,group.key]))).slice(0,32);
  chapters.push({id,title:group.title,number:group.number,isSplit:0});
  for(const file of [pdf,audio])if(file)media.push({...file,chapterId:id});
 }
 return {chapters,media};
}

export async function importSeries(env:Env,actor:Actor,input:Record<string,unknown>){
 const previewId=seriesText(input.previewId,40),title=seriesText(input.title,120),author=seriesText(input.author,100,true);
 const selections=(input.choices??{}) as Record<string,unknown>;
 if(typeof selections!=='object'||Array.isArray(selections))fail('INVALID_INPUT');
 const now=Date.now();
 const ticket=await one<{payload:string;credential:string}>(env.DB,
  'SELECT payload,credential FROM series_scan_previews WHERE owner_id=? AND id=? AND expires_at>?',[actor.userId,previewId,now]);
 if(!ticket){
  const imported=await one<{id:string}>(env.DB,'SELECT id FROM private_series WHERE owner_id=? AND scan_id=?',[actor.userId,previewId]);
  if(imported)return imported;
  fail('SERIES_PREVIEW_EXPIRED',409);
 }
 const draft=JSON.parse(ticket.payload) as Draft;
 if(!openListOrigins(env).includes(draft.origin))fail('SERIES_ORIGIN_DISABLED',403);
 const {chapters,media}=await chapterRecords(draft,selections);
 const valid='EXISTS(SELECT 1 FROM series_scan_previews WHERE owner_id=? AND id=? AND expires_at>?) AND '+liveSession+
  ' AND COALESCE((SELECT revision FROM private_series WHERE id=? AND owner_id=?),0)=?';
 const validity=[actor.userId,previewId,now,actor.sessionId,actor.userId,now,draft.seriesId,actor.userId,draft.revision];
 const committed='EXISTS(SELECT 1 FROM private_series WHERE id=? AND owner_id=? AND commit_id=?)';
 const commitId=crypto.randomUUID(),guard=[draft.seriesId,actor.userId,commitId];
 // 快照消费、版本检查和缺失标记在同一批次内，重复提交只返回原导入结果。
 const results=await env.DB.batch([
  env.DB.prepare('INSERT INTO series_connections(owner_id,origin,credential) SELECT ?,?,? WHERE '+valid+
   ' ON CONFLICT(owner_id,origin) DO UPDATE SET credential=excluded.credential').bind(actor.userId,draft.origin,ticket.credential,...validity),
  env.DB.prepare('INSERT INTO private_series(id,owner_id,origin,folder,title,author,revision,scan_id,commit_id,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE '+valid+
   ' ON CONFLICT(id) DO UPDATE SET title=excluded.title,author=excluded.author,revision=excluded.revision,scan_id=excluded.scan_id,commit_id=excluded.commit_id,updated_at=excluded.updated_at')
   .bind(draft.seriesId,actor.userId,draft.origin,draft.folder,title,author,draft.revision+1,previewId,commitId,now,...validity),
  env.DB.prepare('UPDATE series_media SET available=0 WHERE available=1 AND chapter_id IN (SELECT id FROM series_chapters WHERE series_id=?) AND '+committed)
   .bind(draft.seriesId,...guard),
  env.DB.prepare("INSERT INTO series_chapters(id,series_id,title,number,is_split) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.title'),json_extract(value,'$.number'),json_extract(value,'$.isSplit') FROM json_each(?) WHERE "+committed+
   ' ON CONFLICT(id) DO UPDATE SET title=excluded.title,number=excluded.number,is_split=excluded.is_split').bind(draft.seriesId,JSON.stringify(chapters),...guard),
  env.DB.prepare("INSERT INTO series_media(chapter_id,kind,path,bytes,stamp,available) SELECT json_extract(value,'$.chapterId'),json_extract(value,'$.kind'),json_extract(value,'$.path'),json_extract(value,'$.bytes'),json_extract(value,'$.stamp'),1 FROM json_each(?) WHERE "+committed+
   ' ON CONFLICT(chapter_id,kind) DO UPDATE SET path=excluded.path,bytes=excluded.bytes,stamp=excluded.stamp,available=1').bind(JSON.stringify(media),...guard),
  env.DB.prepare('DELETE FROM series_scan_previews WHERE owner_id=? AND id=? AND '+committed).bind(actor.userId,previewId,...guard)
 ]);
 if(!results[1].meta.changes&&!(await one(env.DB,'SELECT id FROM private_series WHERE id=? AND owner_id=? AND scan_id=?',[draft.seriesId,actor.userId,previewId])))
  fail('SERIES_PREVIEW_EXPIRED',409);
 return {id:draft.seriesId};
}

export async function removeSeries(env:Env,actor:Actor,id:string,input:Record<string,unknown>){
 const {mode,version}=input;
 if((mode!=='files'&&mode!=='all')||typeof version!=='string'||!version)fail('INVALID_INPUT');
 const guard=' WHERE id=? AND owner_id=? AND commit_id=? AND '+liveSession;
 const now=Date.now(),args=[id,actor.userId,version,actor.sessionId,actor.userId,now];
 // Progress references media rows. Keep their identity for a later rescan.
 const token=crypto.randomUUID();
 const result=mode==='all'
  ?await env.DB.prepare('DELETE FROM private_series'+guard).bind(...args).run()
  :(await env.DB.batch([
    env.DB.prepare('UPDATE private_series SET revision=revision+1,commit_id=?,updated_at=?'+guard).bind(token,now,...args),
    env.DB.prepare('UPDATE series_media SET available=0 WHERE chapter_id IN (SELECT id FROM series_chapters WHERE series_id=?) AND EXISTS(SELECT 1 FROM private_series WHERE id=? AND owner_id=? AND commit_id=?)').bind(id,id,actor.userId,token)
   ]))[0];
 if(!result.meta.changes)fail('SERIES_CHANGED',409);
 return {ok:true};
}

export async function listSeries(env:Env,owner:string):Promise<SeriesSummary[]>{
 return read<SeriesSummary>(env.DB,{sql:
  'SELECT s.id,s.title,s.author,s.updated_at updatedAt,s.commit_id version,'+
  ' EXISTS(SELECT 1 FROM series_chapters c JOIN series_media m ON c.id=m.chapter_id WHERE c.series_id=s.id AND m.available=1) hasFiles,'+
  ' (SELECT count(*) FROM series_chapters c WHERE c.series_id=s.id) chapters,'+
  ' (SELECT count(*) FROM series_chapters c WHERE c.series_id=s.id AND EXISTS(SELECT 1 FROM series_media m WHERE m.chapter_id=c.id AND m.available=1)'+
  ' AND NOT EXISTS(SELECT 1 FROM series_media m LEFT JOIN series_progress p USING(chapter_id,kind) WHERE m.chapter_id=c.id AND m.available=1 AND COALESCE(p.complete,0)=0)) completed'+
  ' FROM private_series s WHERE s.owner_id=? ORDER BY s.updated_at DESC,s.id',params:[owner]});
}

export async function seriesDetail(env:Env,owner:string,id:string):Promise<SeriesDetail>{
 const collection=await ownedSeries(env.DB,owner,id);
 const rows=await read<{
  id:string;title:string;number:number|null;kind:SeriesMediaKind;bytes:number;available:number;
  position:number|null;complete:number|null;revision:number|null;
 }>(env.DB,{sql:'SELECT c.id,c.title,c.number,m.kind,m.bytes,m.available,p.position,p.complete,p.revision'+
  ' FROM series_chapters c JOIN series_media m ON m.chapter_id=c.id LEFT JOIN series_progress p USING(chapter_id,kind)'+
  ' WHERE c.series_id=? ORDER BY c.number IS NULL,c.number,c.title,c.id',params:[id]});
 const chapters=new Map<string,SeriesChapter>();
 for(const row of rows){
  const chapter=chapters.get(row.id)??{id:row.id,title:row.title,number:row.number,pdf:null,audio:null};
  chapter[row.kind]={kind:row.kind,url:'/api/series/chapters/'+row.id+'/media/'+row.kind,bytes:row.bytes,
   available:!!row.available,progress:{position:row.position??0,complete:!!row.complete,revision:row.revision??0}};
  chapters.set(row.id,chapter);
 }
 return {id,title:collection.title,author:collection.author,chapters:[...chapters.values()]};
}

async function ownedMedia(db:D1Database,owner:string,chapter:string,kind:SeriesMediaKind){
 const media=await one<StoredMedia&{origin:string;folder:string;credential:string}>(db,
  'SELECT m.*,s.origin,s.folder,k.credential FROM series_media m JOIN series_chapters c ON c.id=m.chapter_id'+
  ' JOIN private_series s ON s.id=c.series_id JOIN series_connections k USING(owner_id,origin)'+
  ' WHERE m.chapter_id=? AND m.kind=? AND s.owner_id=?',[chapter,kind,owner]);
 if(!media)fail('NOT_FOUND',404);
 if(!media.available)fail('SERIES_FILE_MISSING',404);
 return media;
}

export async function seriesMedia(env:Env,owner:string,chapter:string,kind:SeriesMediaKind,request:Request){
 const media=await ownedMedia(env.DB,owner,chapter,kind);
 const prefix=media.folder==='/'?media.folder:media.folder+'/';
 if(!media.path.startsWith(prefix)||media.path.slice(prefix.length).includes('/'))fail('NOT_FOUND',404);
 const credential=await openOpenList(env.AUTH_SECRET,owner,media.origin,media.credential);
 return openList(env,media.origin,credential).media(media.path,kind,media.bytes,request);
}

export async function saveSeriesProgress(env:Env,actor:Actor,chapter:string,input:Record<string,unknown>){
 const {kind,position,revision,complete}=input;
 if((kind!=='pdf'&&kind!=='audio')||typeof position!=='number'||!Number.isFinite(position)||position<0||
   (kind==='pdf'&&!Number.isSafeInteger(position))||position>(kind==='pdf'?1000000:31536000)||
   typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0||typeof complete!=='boolean')fail('INVALID_INPUT');
 await ownedMedia(env.DB,actor.userId,chapter,kind);
 const result=await env.DB.prepare(
  'INSERT INTO series_progress(chapter_id,kind,position,complete,revision)'+
  ' SELECT m.chapter_id,m.kind,?,?,? FROM series_media m JOIN series_chapters c ON c.id=m.chapter_id JOIN private_series s ON s.id=c.series_id'+
  ' LEFT JOIN series_progress p USING(chapter_id,kind) WHERE m.chapter_id=? AND m.kind=? AND s.owner_id=? AND m.available=1 AND COALESCE(p.revision,0)=? AND '+liveSession+
  ' ON CONFLICT(chapter_id,kind) DO UPDATE SET position=excluded.position,complete=excluded.complete,revision=excluded.revision')
  .bind(position,complete?1:0,revision+1,chapter,kind,actor.userId,revision,actor.sessionId,actor.userId,Date.now()).run();
 if(!result.meta.changes)fail('REVISION_CONFLICT',409);
 return {position,complete,revision:revision+1} satisfies SeriesProgress;
}
