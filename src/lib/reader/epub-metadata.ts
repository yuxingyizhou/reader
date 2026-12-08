import {DOMParser,type Element as XmlElement} from '@xmldom/xmldom';
import {validIsbn} from '../bookshelf/normalize';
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

export async function readEpubMetadata(archive:ReaderArchive,signal:AbortSignal,withCover=true):Promise<EpubMetadata>{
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
 const isbn=isbns.find(value=>value.length===13)||isbns[0]||null;
 const description=metadata?values(metadata,'description')[0]?.textContent||'':'';
 const intro=trimmed(description.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' '),4000)||null;
 let cover:EpubMetadata['cover']=null;
 if(withCover){
  const manifest=values(root,'manifest')[0];
  const items=manifest?values(manifest,'item'):[];
  const legacy=meta.find(item=>item.getAttribute('name')?.toLowerCase()==='cover')?.getAttribute('content')?.replace(/^#/,'');
  const candidates=[
   ...items.filter(item=>item.getAttribute('properties')?.split(/\s+/).includes('cover-image')),
   ...items.filter(item=>!!legacy&&item.getAttribute('id')===legacy)
  ];
  for(const item of new Set(candidates)){
   const href=item.getAttribute('href');
   const path=href&&resolveReaderPath(archive.packagePath,href);
   if(!path||!archive.paths.includes(path))continue;
   try{
    const bytes=await archive.read(path,MAX_COVER_BYTES),mime=rasterCoverType(bytes);
    if(mime){cover={bytes,mime};break;}
   }catch{signal.throwIfAborted();}
  }
 }
 signal.throwIfAborted();
 return {title,author,isbn,intro,cover};
}
