import {DOMParser,type Element as XmlElement} from '@xmldom/xmldom';
import {canonicalIsbn,validIsbn} from '../bookshelf/normalize';
import {MAX_COVER_BYTES,rasterCoverType} from '../bookshelf/cover-raster';
import {resolveReaderPath,type ReaderArchive} from './archive';
import {ReaderError} from './types';

export type EpubMetadata={
 title:string;author:string;isbn:string|null;intro:string|null;
 cover:{bytes:Uint8Array<ArrayBuffer>;mime:string}|null;
};
const values=(element:XmlElement,name:string)=>Array.from(element.getElementsByTagNameNS('*',name));
const trimmed=(value:string,max:number)=>[...value.replace(/\s+/g,' ').trim()].slice(0,max).join('');

function parsePackage(value:string){
 if(/<!DOCTYPE|<!ENTITY/i.test(value))throw new ReaderError('INVALID_EPUB');
 try{
  const root=new DOMParser({onError:(level)=>{if(level!=='warning')throw new ReaderError('INVALID_EPUB');}}).parseFromString(value,'application/xml').documentElement;
  if(!root||root.localName!=='package'||!values(root,'spine').length)throw new ReaderError('INVALID_EPUB');
  return root;
 }catch{throw new ReaderError('INVALID_EPUB');}
}

async function readCover(archive:ReaderArchive,signal:AbortSignal,href:string){
 const path=resolveReaderPath(archive.packagePath,href)?.split('#')[0];
 if(!path||!archive.paths.includes(path))return null;
 try{
  const bytes=await archive.read(path,MAX_COVER_BYTES),mime=rasterCoverType(bytes);
  if(mime)return {bytes,mime};
  if(!/\.(?:x?html?|svg)$/i.test(path)||bytes.length>256*1024)return null;
  const markup=new TextDecoder().decode(bytes);
  if(/<!DOCTYPE|<!ENTITY/i.test(markup))return null;
  const page=new DOMParser({onError:()=>{}}).parseFromString(markup,'application/xml').documentElement;
  if(!page)return null;
  // EPUB 2 的封面项可能指向一个 XHTML 页面。仅从书包读取页面引用的原始位图。
  const images=[...values(page,'img'),...values(page,'image'),...(page.localName==='image'?[page]:[])];
  for(const image of images.slice(0,8)){
   const src=image.getAttribute('src')||image.getAttribute('href')||image.getAttributeNS('http://www.w3.org/1999/xlink','href');
   const imagePath=src&&resolveReaderPath(path,src)?.split('#')[0];
   if(!imagePath||!archive.paths.includes(imagePath))continue;
   const imageBytes=await archive.read(imagePath,MAX_COVER_BYTES),imageMime=rasterCoverType(imageBytes);
   if(imageMime)return {bytes:imageBytes,mime:imageMime};
  }
 }catch{signal.throwIfAborted();}
 return null;
}

export async function readEpubMetadata(archive:ReaderArchive,signal:AbortSignal,withCover=true,preferredIsbn?:string|null):Promise<EpubMetadata>{
 const root=parsePackage(new TextDecoder().decode(await archive.read(archive.packagePath,MAX_COVER_BYTES)));
 const metadata=values(root,'metadata')[0];
 const meta=metadata?values(metadata,'meta'):[];
 const creators=metadata?values(metadata,'creator'):[];
 const authors=creators.filter(item=>{
  const roles=meta.filter(field=>field.getAttribute('property')==='role'&&!!item.getAttribute('id')&&field.getAttribute('refines')==='#'+item.getAttribute('id'));
  const legacyRole=item.getAttributeNS('http://www.idpf.org/2007/opf','role')||item.getAttribute('role');
  return legacyRole==='aut'||roles.some(field=>field.textContent?.trim()==='aut');
 });
 const title=trimmed(metadata?values(metadata,'title')[0]?.textContent||'':'',120);
 const author=trimmed((authors.length?authors:creators).map(item=>item.textContent?.trim()).filter(Boolean).join('、'),100);
 const identifiers=metadata?values(metadata,'identifier'):[];
 const isbns=identifiers.map(item=>(item.textContent||'').replace(/^\s*(?:urn:)?isbn(?:-1[03])?\s*:?\s*/i,'').replace(/[\s-]/g,'').toUpperCase())
  .filter(value=>validIsbn(value)&&(value.length===10||/^97[89]/.test(value)));
 // 同一本 EPUB 可能同时列出纸书和电子版号码。关联已有藏书时先找对应的号码。
 const preferred=canonicalIsbn(preferredIsbn);
 const isbn=isbns.find(value=>preferred&&canonicalIsbn(value)===preferred)||isbns.find(value=>value.length===13)||isbns[0]||null;
 const description=metadata?values(metadata,'description')[0]?.textContent||'':'';
 const plain=description.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<\/?(?:p|br|div|li|h[1-6])\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,' ')
  .replace(/&nbsp;/gi,' ').split(/\r?\n/).map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n\n');
 const intro=Array.from(plain).slice(0,4000).join('').trim()||null;
 let cover:EpubMetadata['cover']=null;
 if(withCover){
  const manifest=values(root,'manifest')[0];
  const items=manifest?values(manifest,'item'):[];
  const legacy=meta.find(item=>item.getAttribute('name')?.toLowerCase()==='cover')?.getAttribute('content')?.replace(/^#/,'');
  const candidates=[
   ...items.filter(item=>item.getAttribute('properties')?.split(/\s+/).includes('cover-image')),
   ...items.filter(item=>!!legacy&&item.getAttribute('id')===legacy),
   ...values(root,'reference').filter(item=>item.getAttribute('type')==='cover')
  ];
  for(const href of new Set(candidates.map(item=>item.getAttribute('href')).filter((href):href is string=>!!href))){
   cover=await readCover(archive,signal,href);
   if(cover)break;
  }
 }
 signal.throwIfAborted();
 return {title,author,isbn,intro,cover};
}
