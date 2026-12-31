import {Reader} from '@zip.js/zip.js';
import {openReaderZip} from '../../../lib/reader/archive';
import {readEpubMetadata} from '../../../lib/reader/epub-metadata';
import type {ShelfMetadata} from '../../../lib/bookshelf/types';
import {canonicalIsbn} from '../../../lib/bookshelf/normalize';
import {one,read} from '../db';
import type {Env} from '../env';
import {saveEmbeddedCover} from '../book-covers/store';
import {shelfIdentity} from '../shelf/shelf-store';
import type {UploadRow} from './reader-file-state';

class StoredEpubReader extends Reader<R2Bucket>{
 constructor(private readonly bucket:R2Bucket,private readonly upload:UploadRow,private readonly signal:AbortSignal){
  super(bucket);
  this.size=upload.bytes;
 }

 async readUint8Array(index:number,length:number){
  this.signal.throwIfAborted();
  const size=Math.min(this.size-index,length);
  if(size<=0)return new Uint8Array();
  const item=await this.bucket.get(this.upload.object_key,{range:{offset:index,length:size}});
  if(!item)throw Error('INVALID_EPUB');
  return new Uint8Array(await item.arrayBuffer());
 }
}

export async function importStoredEpubMetadata(env:Env,ownerId:string,uploadId:string,entryId:string|null,coverOnly=false){
 const bucket=env.READER_FILES;
 if(!bucket)return;
 const upload=await one<UploadRow>(env.DB,"SELECT * FROM reader_uploads WHERE id=? AND owner_id=? AND status='ready'",[uploadId,ownerId]);
 if(!upload)return;
 const entries=await read<{id:string;metadata:string;epub_intro:string|null;cover_state:string}>(env.DB,{
  sql:`SELECT e.id,e.metadata,e.epub_intro,c.state cover_state FROM shelf_entries e JOIN book_covers c ON c.entry_id=e.id
   WHERE e.user_id=? AND e.book_id=? AND e.hidden=0 AND (? IS NULL OR e.id=?) LIMIT 2`,
  params:[ownerId,upload.book_id,entryId,entryId]
 });
 if(entries.length!==1)return;
 const [entry]=entries;
 const current=JSON.parse(entry.metadata) as ShelfMetadata;
 const needCover=!['ready','deleted'].includes(entry.cover_state);
 if(coverOnly&&!needCover)return entry.cover_state==='ready'?'existing':'deleted';
 if(current.isbn&&entry.epub_intro&&!needCover)return;

 const signal=AbortSignal.timeout(12000);
 const archive=await openReaderZip(new StoredEpubReader(bucket,upload,signal),upload.bytes,signal,'metadata');
 try{
  const epub=await readEpubMetadata(archive,signal,needCover,current.isbn);
  if(current.isbn&&epub.isbn&&canonicalIsbn(current.isbn)!==canonicalIsbn(epub.isbn))return;
  if(coverOnly){
   if(!epub.cover)return 'missing';
   await saveEmbeddedCover(env,entry.id,uploadId,epub.cover);
   const row=await one<{state:string}>(env.DB,'SELECT state FROM book_covers WHERE entry_id=?',[entry.id]);
   return row?.state==='ready'?'saved':'missing';
  }
  const isbn=current.isbn||epub.isbn;
  const intro=entry.epub_intro||epub.intro;
  const updated={...current,isbn};
  // 上传完成后异步读取书包，写入前确认馆主没有同时改动书目信息。
 const saved=await env.DB.prepare(`UPDATE shelf_entries SET metadata=?,identity_key=?,epub_intro=?
   WHERE id=? AND user_id=? AND book_id=? AND hidden=0 AND metadata=? AND epub_intro IS ?
   AND EXISTS (SELECT 1 FROM reader_uploads WHERE id=? AND owner_id=? AND status='ready')`)
   .bind(JSON.stringify(updated),shelfIdentity(updated),intro,entry.id,ownerId,upload.book_id,entry.metadata,entry.epub_intro,uploadId,ownerId).run();
  if(saved.meta.changes&&epub.cover)await saveEmbeddedCover(env,entry.id,uploadId,epub.cover);
 }finally{archive.dispose();}
}
