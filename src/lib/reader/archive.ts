import {DOMParser} from '@xmldom/xmldom';
import {ZipReader,BlobReader,type FileEntry,type Reader} from '@zip.js/zip.js';
import {ReaderError} from './types';
const MAX_FILE=30*1024*1024,MAX_EXPANDED=150*1024*1024;
export interface ReaderArchive{packagePath:string;paths:string[];read(path:string,maxBytes?:number):Promise<Uint8Array<ArrayBuffer>>;dispose():void;}
function decoded(path:string){try{if(/\\|\0|%25/i.test(path))return null;const value=decodeURIComponent(path);return /[\x00-\x1f\\]/.test(value)?null:value;}catch{return null;}}
function entryPath(path:string){const value=decoded(path);if(!value||value.startsWith('/')||value.split('/').includes('..')||/^[^/]*:/.test(value))return null;return value.split('/').filter(p=>p&&p!=='.').join('/');}
export function resolveReaderPath(base:string,href:string):string|null{
 const value=decoded(href);if(value===null||/^[a-z][\w+.-]*:|^\/|\?/i.test(value))return null;
 const hash=value.indexOf('#'),path=hash<0?value:value.slice(0,hash),fragment=hash<0?'':value.slice(hash);
 if(!path)return base.split('#')[0]+fragment;
 const parts=base.split('#')[0].split('/').slice(0,-1);for(const p of path.split('/')){if(!p||p==='.')continue;if(p==='..'){if(!parts.length)return null;parts.pop();}else parts.push(p);}return parts.join('/')+fragment;
}
// Only reject books whose entire linear reading order requires a fixed canvas.
function fixedBook(opf:string){
 if(!/pre-paginated/i.test(opf))return false;
 const doc=new DOMParser().parseFromString(opf,'application/xml');
 const fixed=Array.from(doc.getElementsByTagNameNS('*','meta')).some(m=>
  !m.hasAttribute('refines')&&m.getAttribute('property')==='rendition:layout'&&m.textContent?.trim()==='pre-paginated');
 const spine=Array.from(doc.getElementsByTagNameNS('*','itemref')).filter(r=>r.getAttribute('linear')!=='no');
 return spine.length?spine.every(r=>{
  const props=(r.getAttribute('properties')||'').split(/\s+/);
  return props.includes('rendition:layout-pre-paginated')||(fixed&&!props.includes('rendition:layout-reflowable'));
 }):fixed;
}
export function openReaderArchive(file:Blob,signal:AbortSignal,mode:'read'|'metadata'='read'){
 return openReaderZip(new BlobReader(file),file.size,signal,mode);
}
export async function openReaderZip(input:Reader<unknown>,size:number,signal:AbortSignal,mode:'read'|'metadata'='read'):Promise<ReaderArchive>{
 signal.throwIfAborted();if(size>MAX_FILE)throw new ReaderError('TOO_LARGE');
 const reader=new ZipReader(input,{useWebWorkers:false});let disposed=false;
 try{
  const entries=await reader.getEntries();signal.throwIfAborted();if(entries.length>10000)throw new ReaderError('TOO_LARGE');
  const files=new Map<string,FileEntry>();let declared=0;
  for(const entry of entries){if(entry.directory)continue;const path=entryPath(entry.filename);if(!path||files.has(path))throw new ReaderError('INVALID_EPUB');if(entry.encrypted)throw new ReaderError('DRM_UNSUPPORTED');declared+=entry.uncompressedSize;if(declared>MAX_EXPANDED)throw new ReaderError('TOO_LARGE');files.set(path,entry);}
  if(files.has('META-INF/encryption.xml'))throw new ReaderError('DRM_UNSUPPORTED');
  const sizes=new Map<string,number>();
  const read=async(path:string,maxBytes=MAX_EXPANDED)=>{
   signal.throwIfAborted();if(disposed)throw new ReaderError('INVALID_EPUB');const clean=path.split('#')[0],entry=files.get(clean);if(!entry?.getData)throw new ReaderError('INVALID_EPUB');
   if(entry.uncompressedSize>maxBytes)throw new ReaderError('TOO_LARGE');
   const chunks:Uint8Array[]=[];let length=0;const other=[...sizes].reduce((sum,[name,size])=>sum+(name===clean?0:size),0);
   await entry.getData(new WritableStream<Uint8Array>({write(chunk){signal.throwIfAborted();length+=chunk.length;if(length>Math.min(maxBytes,MAX_EXPANDED-other))throw new ReaderError('TOO_LARGE');chunks.push(chunk.slice());}}),{signal,useWebWorkers:false,checkSignature:true});
   sizes.set(clean,length);const data=new Uint8Array(length);let at=0;for(const chunk of chunks){data.set(chunk,at);at+=chunk.length;}return data;
  };
  const xml=async(path:string)=>{const bytes=await read(path,2*1024*1024);const text=new TextDecoder().decode(bytes);if(/<!DOCTYPE|<!ENTITY/i.test(text))throw new ReaderError('INVALID_EPUB');return text;};
  const container=await xml('META-INF/container.xml'),match=container.match(/<(?:[\w.-]+:)?rootfile\b[^>]*\bfull-path\s*=\s*(["'])(.*?)\1/i);
  const path=match&&entryPath(match[2]);if(!path||!files.has(path))throw new ReaderError('INVALID_EPUB');const opf=await xml(path);if(mode==='read'&&fixedBook(opf))throw new ReaderError('UNSUPPORTED_LAYOUT');
  const dispose=()=>{if(disposed)return;disposed=true;sizes.clear();files.clear();void reader.close();signal.removeEventListener('abort',dispose);};signal.addEventListener('abort',dispose,{once:true});
  return {packagePath:path,paths:[...files.keys()],read,dispose};
 }catch(error){await reader.close();if(error instanceof ReaderError||signal.aborted)throw error;throw new ReaderError('INVALID_EPUB');}
}
