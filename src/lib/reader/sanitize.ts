import DOMPurify from 'dompurify';
import {resolveReaderPath,type ReaderArchive} from './archive';
import {sanitizeReaderCss,type ReaderResources} from './reader-css';
import {ReaderError} from './types';
export const READER_CSP="default-src 'none'; script-src 'none'; connect-src 'none'; img-src blob:; font-src blob:; style-src 'unsafe-inline' blob:; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
export async function sanitizeReaderHtml(source:string,base:string,resources:ReaderResources):Promise<string>{
 if(/<!ENTITY/i.test(source)||/<!DOCTYPE\s+[^>]*(?:SYSTEM|PUBLIC|\[)/i.test(source))throw new ReaderError('INVALID_EPUB');
 // XHTML permits <title/> and <style/>; HTML parsing treats them as open
 // raw-text elements and swallows the remaining chapter. Serialize a valid
 // XML tree through an inert HTML document before applying the sanitizer.
 const parsed=new DOMParser().parseFromString(source,'application/xhtml+xml');
 if(!parsed.querySelector('parsererror')&&parsed.documentElement.localName==='html'){
  const html=document.implementation.createHTMLDocument('');html.replaceChild(html.importNode(parsed.documentElement,true),html.documentElement);source=html.documentElement.outerHTML;
 }
 const clean=DOMPurify.sanitize(source,{WHOLE_DOCUMENT:true,FORBID_TAGS:['script','iframe','object','embed','form','input','button','textarea','select','foreignObject','use','animate','set','audio','video','source','track','base','meta'],FORBID_ATTR:['srcset','ping','action','formaction','target','poster'],ADD_ATTR:['epub:type'],ALLOW_DATA_ATTR:false});
 const doc=new DOMParser().parseFromString(clean,'text/html');
 // A cover wrapped in SVG still goes through the local image allowlist below.
 for(const svg of doc.querySelectorAll('svg')){
  const image=svg.firstElementChild;
  if(svg.childElementCount!==1||image?.localName!=='image')continue;
  const href=image.getAttribute('href')||image.getAttribute('xlink:href');
  if(!href)continue;
  const img=doc.createElement('img');
  img.setAttribute('src',href);img.alt=svg.getAttribute('aria-label')||'';
  svg.replaceWith(img);
 }
 for(const link of [...doc.querySelectorAll('link')]){if(link.rel==='stylesheet'){const path=resolveReaderPath(base,link.getAttribute('href')||'');if(path){const url=await resources.url(path);if(url)link.href=url;else link.remove();}else link.remove();}else link.remove();}
 for(const element of [...doc.querySelectorAll('*')]){
  for(const attr of [...element.attributes])if(/^on/i.test(attr.name)||['srcdoc','xlink:href','xml:base'].includes(attr.name))element.removeAttribute(attr.name);
  if(element.hasAttribute('style'))element.setAttribute('style',(await sanitizeReaderCss('x{'+element.getAttribute('style')+'}',base,resources)).replace(/^x\{|\}$/g,''));
  if(element.tagName==='STYLE')element.textContent=await sanitizeReaderCss(element.textContent||'',base,resources);
  // Check original filenames before rewriting them to blob URLs.
  if(element.tagName==='IMG'){
   const link=element.closest('a'),file=element.getAttribute('src')?.split('/').pop()||'';
   const marker=/^(?:注|注释|脚注|footnote|noteref|note|zhushi|zhu)(?:[-_ ]?\d+)?(?:\.\w+)?$/i;
   if(link?.getAttribute('epub:type')?.split(/\s+/).includes('noteref')||link?.getAttribute('role')==='doc-noteref'||
      marker.test(element.getAttribute('alt')?.trim()||'')||marker.test(file)||
      (link&&/^(?:#|[^:]*#)(?:fn|note|footnote|zhu)[-_.\d]/i.test(link.getAttribute('href')||link.getAttribute('data-reader-target')||''))){
    element.setAttribute('data-reader-note','');
   }
  }
  for(const attr of ['src','href'])if(element.hasAttribute(attr)&&element.tagName!=='LINK'){
   const value=element.getAttribute(attr)||'';
   if(element.tagName==='A'&&attr==='href'){
    const path=resolveReaderPath(base,value);element.removeAttribute('href');if(path)element.setAttribute('data-reader-target',path);else if(/^https?:\/\//i.test(value))element.setAttribute('data-reader-external',value);
   }else{const path=resolveReaderPath(base,value),url=path?await resources.url(path):'';if(url)element.setAttribute(attr,url);else element.removeAttribute(attr);}
  }
 }
 const meta=doc.createElement('meta');meta.httpEquiv='Content-Security-Policy';meta.content=READER_CSP;doc.head.insertBefore(meta,doc.head.firstChild);
 return '<!DOCTYPE html>'+doc.documentElement.outerHTML;
}
export function createReaderResources(archive:ReaderArchive,manifest:Map<string,string>):ReaderResources{
 const urls=new Map<string,Promise<string>>(),created:string[]=[];let disposed=false;
 const resources:ReaderResources={url(path){const [name,fragment]=path.split('#');if(disposed)return Promise.resolve('');const type=manifest.get(name);if(!type||! /^(?:image\/(?:png|jpeg|gif|webp|svg\+xml)|font\/[a-z0-9.-]+|application\/(?:vnd\.ms-opentype|font-woff)|text\/css)$/i.test(type))return Promise.resolve('');
  let pending=urls.get(name);if(!pending){pending=(async()=>{const bytes=await archive.read(name);let blob:Blob;
   if(type==='text/css')blob=new Blob([await sanitizeReaderCss(new TextDecoder().decode(bytes),name,{url:target=>manifest.get(target.split('#')[0])==='text/css'?Promise.resolve(''):resources.url(target),dispose(){}})],{type});
   else if(type==='image/svg+xml'){const svg=DOMPurify.sanitize(new TextDecoder().decode(bytes),{USE_PROFILES:{svg:true},FORBID_TAGS:['foreignObject','use','script','animate','set','style','image'],FORBID_ATTR:['href','xlink:href','style']});blob=new Blob([svg],{type});}
   else blob=new Blob([bytes as BlobPart],{type});
   if(disposed)return '';const url=URL.createObjectURL(blob);created.push(url);return url;})();urls.set(name,pending);}
  return pending.then(url=>url+(url&&fragment?'#'+fragment:''));},dispose(){disposed=true;for(const url of created)URL.revokeObjectURL(url);created.length=0;urls.clear();}};return resources;
}
