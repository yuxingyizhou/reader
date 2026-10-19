import {Book,EpubCFI} from 'epubjs';
import type Section from 'epubjs/types/section';
import type {ReaderArchive} from './archive';
import {resolveReaderPath} from './archive';
import {createReaderResources,sanitizeReaderHtml} from './sanitize';
import type {ReaderResources} from './reader-css';
import {ReaderError,type ReaderPosition,type ReaderSettings,type ReaderTocItem} from './types';
import {createPageTurner} from './page-turner';
type Chapter={section:Section;html:string;frame:HTMLIFrameElement;count:number;resources:ReaderResources};
type Spot={section:number;page:number};
type PageView={element:HTMLElement;loaded:Promise<void>;cleanups:(()=>void)[];disposed:boolean};
export interface EpubEngine{toc:ReaderTocItem[];go(target:string):Promise<void>;turn(direction:-1|1):Promise<void>;configure(settings:ReaderSettings):Promise<void>;position():ReaderPosition|null;dispose():void;}
export async function createEpubEngine(options:{host:HTMLElement;archive:ReaderArchive;settings:ReaderSettings;signal:AbortSignal;onPosition:(position:ReaderPosition)=>void;onDocument:(doc:Document)=>()=>void;onError?:(error:unknown)=>void;onTurn?:()=>void;canInteract?:()=>boolean}):Promise<EpubEngine>{
 const {host,archive,signal}=options;let disposed=false,settings={...options.settings},spot:Spot={section:0,page:0},position:ReaderPosition|null=null,turner:ReturnType<typeof createPageTurner>|null=null,queue=Promise.resolve();
 const pageViews=new Map<string,PageView>(),layouts=new Map<string,string>();
 const chapters=new Map<number,Chapter>(),manifest=new Map<string,string>(),root='https://reader.invalid/',decoder=new TextDecoder();
 const xml=(source:string)=>{if(/<!ENTITY|<!DOCTYPE[^>]*(?:\[|SYSTEM|PUBLIC)/i.test(source))throw new ReaderError('INVALID_EPUB');const doc=new DOMParser().parseFromString(source,'application/xml');if(doc.querySelector('parsererror'))throw new ReaderError('INVALID_EPUB');return doc;};
 try{const packageDoc=xml(decoder.decode(await archive.read(archive.packagePath)));
 for(const item of packageDoc.querySelectorAll('manifest > item')){const path=resolveReaderPath(archive.packagePath,item.getAttribute('href')||'');if(path)manifest.set(path,item.getAttribute('media-type')||'');}
 if(!manifest.size)throw new ReaderError('INVALID_EPUB');
 for(const item of packageDoc.querySelectorAll('manifest > item')){if((item.getAttribute('properties')||'').split(/\s+/).includes('nav')||item.getAttribute('media-type')==='application/x-dtbncx+xml'){const path=resolveReaderPath(archive.packagePath,item.getAttribute('href')||'');if(!path)throw new ReaderError('INVALID_EPUB');xml(decoder.decode(await archive.read(path)));}}
 }catch(error){archive.dispose();throw error;}
 const book=new Book({replacements:'none',requestMethod:async(url:string)=>{if(!url.startsWith(root))throw new ReaderError('UNSAFE_RESOURCE');const path=decodeURIComponent(url.slice(root.length)).split('#')[0];return xml(decoder.decode(await archive.read(path)));}});
 // Native DOM parsing only; no raw EPUB/JSZip path or network loading.
 // epub.js only resolves its navigation deferred on success. Convert failures
 // to a settled fallback first, then reject our initialization with the cause.
 let navigationError:unknown=null;const loadNavigation=book.loadNavigation.bind(book);
 book.loadNavigation=packaging=>loadNavigation(packaging).catch(error=>{navigationError=error;return loadNavigation({} as XMLDocument);});
 const opening=(async()=>{await book.open(root+archive.packagePath,'opf');await book.ready;if(navigationError)throw navigationError;})();
 let abortInit:(()=>void)|undefined;
 try{await Promise.race([opening,new Promise<never>((_,reject)=>{abortInit=()=>reject(new DOMException('Cancelled','AbortError'));signal.addEventListener('abort',abortInit,{once:true});if(signal.aborted)abortInit();})]);signal.throwIfAborted();}
 catch(error){archive.dispose();void opening.finally(()=>book.destroy()).catch(()=>{});throw error;}
 finally{if(abortInit)signal.removeEventListener('abort',abortInit);}
 const sections:Section[]=[];book.spine.each((section:Section)=>{if(section.linear!==false)sections.push(section);});if(!sections.length)throw new ReaderError('INVALID_EPUB');
 const toc=book.navigation.toc as unknown as {id:string;label:string;href:string;subitems?:unknown[]}[];
 const convert=(items:typeof toc):ReaderTocItem[]=>items.map(item=>({id:item.id,label:item.label.trim(),href:item.href,children:convert((item.subitems||[]) as typeof toc)}));
 const alive=()=>{signal.throwIfAborted();if(disposed)throw new DOMException('Disposed','AbortError');};
 const dimensions=()=>({width:Math.max(240,Math.floor(Math.min(1840,host.clientWidth||1000)/2)),height:Math.max(430,Math.min(1100,window.innerHeight-170))});
 let {width,height}=dimensions();
 const frameHtml=(html:string,page:number)=>{let prepared=layouts.get(html);if(!prepared){const doc=new DOMParser().parseFromString(html,'text/html'),style=doc.createElement('style'),pad=34,night=settings.theme==='night';style.textContent=`html{margin:0!important;padding:0!important;overflow:hidden!important;background:transparent!important;color:${night?'#ded4bd':'#383b32'}!important}body{box-sizing:content-box!important;margin:${pad}px!important;padding:0!important;width:${width-pad*2}px!important;height:${height-pad*2}px!important;column-width:${width-pad*2}px!important;column-gap:${pad*2}px!important;column-fill:auto!important;max-width:none!important;min-width:0!important;overflow:visible!important;background:transparent!important;transform:translateX(var(--reader-page-offset,0px))!important;font-family:"Noto Serif SC","Songti SC",SimSun,serif!important;font-size:${settings.fontSize}px!important;line-height:${settings.lineHeight}!important;text-align:justify!important;word-wrap:break-word!important}p,div,span,li{font-size:inherit!important;line-height:inherit!important;color:inherit!important}p{orphans:2;widows:2}img,svg{max-width:100%!important;max-height:${height-pad*2}px!important;object-fit:contain}table,pre{max-width:100%!important;white-space:pre-wrap!important;overflow-wrap:anywhere}h1,h2,h3{break-after:avoid;font-size:1.35em!important}a{color:inherit;text-decoration:underline;cursor:pointer}`;doc.head.appendChild(style);doc.documentElement.removeAttribute('style');prepared=doc.documentElement.outerHTML;layouts.set(html,prepared);}return '<!doctype html>'+prepared.replace('<html','<html style="--reader-page-offset:-'+page*width+'px"');};
 const frame=async(html:string,page:number)=>{alive();const f=document.createElement('iframe');f.title='书籍正文';f.setAttribute('sandbox','allow-same-origin');f.style.cssText=`border:0;width:${width}px;height:${height}px;display:block;background:transparent`;f.srcdoc=frameHtml(html,page);const loaded=new Promise<void>((resolve,reject)=>{const abort=()=>{f.remove();reject(new DOMException('Cancelled','AbortError'));};signal.addEventListener('abort',abort,{once:true});const finish=(error?:unknown)=>{signal.removeEventListener('abort',abort);f.onload=f.onerror=null;if(error)reject(error);else resolve();};f.onload=()=>finish();f.onerror=()=>finish(new ReaderError('INVALID_EPUB'));if(signal.aborted)abort();});return {frame:f,loaded};};
 const chapter=async(index:number):Promise<Chapter>=>{alive();const existing=chapters.get(index);if(existing)return existing;const section=sections[index],path=resolveReaderPath(archive.packagePath,section.href);if(!path)throw new ReaderError('INVALID_EPUB');const resources=createReaderResources(archive,manifest);let f:HTMLIFrameElement|null=null;
  try{const html=await sanitizeReaderHtml(decoder.decode(await archive.read(path)),path,resources),made=await frame(html,0);f=made.frame;f.style.position='fixed';f.style.left='-20000px';host.appendChild(f);await made.loaded;await Promise.all([...f.contentDocument!.images].map(img=>img.decode().catch(()=>{})));await f.contentDocument!.fonts.ready;alive();const body=f.contentDocument!.body,count=Math.max(1,Math.ceil((body.scrollWidth+68)/width));const value={section,html,frame:f,count,resources};chapters.set(index,value);return value;}catch(e){f?.remove();resources.dispose();throw e;}
 };
 const move=async(from:Spot,direction:-1|1):Promise<Spot|null>=>{const current=await chapter(from.section),page=from.page+direction*2;if(page>=0&&page<current.count)return {section:from.section,page};const next=from.section+direction;if(next<0||next>=sections.length)return null;const other=await chapter(next);return {section:next,page:direction===1?0:Math.floor((other.count-1)/2)*2};};
 const pageCfi=(ch:Chapter,page:number)=>{const doc=ch.frame.contentDocument!,walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);let node:Node|null;const range=doc.createRange(),left=page*width;
  while((node=walker.nextNode())){if(!node.textContent?.trim())continue;range.selectNodeContents(node);const rects=[...range.getClientRects()];if(!rects.some(rect=>rect.right>left&&rect.left<left+width))continue;let lo=0,hi=node.textContent.length-1;while(lo<hi){const mid=Math.floor((lo+hi)/2);range.setStart(node,mid);range.setEnd(node,mid+1);if(range.getBoundingClientRect().left<left)lo=mid+1;else hi=mid;}range.setStart(node,lo);range.collapse(true);return new EpubCFI(range,ch.section.cfiBase).toString();}
  return new EpubCFI(doc.body,ch.section.cfiBase).toString();};
 // At a column break a collapsed caret may sit at the previous column's end.
 // Measure its character, as pageCfi does, to restore the intended page.
 const cfiPage=(ch:Chapter,cfi:string)=>{try{const range=new EpubCFI(cfi).toRange(ch.frame.contentDocument!);if(range.collapsed&&range.startContainer.nodeType===Node.TEXT_NODE&&range.startOffset<(range.startContainer.textContent?.length||0))range.setEnd(range.startContainer,range.startOffset+1);return Math.max(0,Math.min(ch.count-1,Math.floor(range.getBoundingClientRect().left/width)));}catch{return 0;}};
 let viewGeneration=0,shownPages:HTMLElement[]=[];
 const view=document.createElement('div');view.className='reader-paper-stage';host.appendChild(view);
 const releasePage=(page:PageView)=>{page.disposed=true;for(const cleanup of page.cleanups)cleanup();page.cleanups=[];page.element.remove();};
 const render=async()=>{
  alive();const revision=++viewGeneration,current=await chapter(spot.section),previous=await move(spot,-1),next=await move(spot,1),wanted=new Map<string,PageView>(),pages:HTMLElement[]=[];
  for(const [windowIndex,spread] of [previous,spot,next].entries())for(let side=0;side<2;side++){
   const pageNo=spread?spread.page+side:side,key=spread?`${spread.section}:${pageNo}`:`empty:${windowIndex}:${side}`;
   let record=pageViews.get(key);
   if(!record){
    const page=document.createElement('div');page.className='reader-page';page.dataset.density='soft';record={element:page,loaded:Promise.resolve(),cleanups:[],disposed:false};pageViews.set(key,record);
    if(spread){const ch=await chapter(spread.section);if(pageNo<ch.count){
     const made=await frame(ch.html,pageNo);page.appendChild(made.frame);const owned=record;
     record.loaded=made.loaded.then(async()=>{
      if(disposed||owned.disposed)return;const doc=made.frame.contentDocument!;owned.cleanups.push(options.onDocument(doc));
      const click=(event:MouseEvent)=>{const a=(event.target as Element)?.closest?.('a');if(!a)return;event.preventDefault();const target=a.getAttribute('data-reader-target'),external=a.getAttribute('data-reader-external');if(target){const sectionHref=target.replace(archive.packagePath.split('/').slice(0,-1).join('/')+'/','');void api.go(sectionHref).catch(error=>options.onError?.(error));}else if(external&&event.isTrusted&&/^https?:\/\//i.test(external))window.open(external,'_blank','noopener,noreferrer');};
      const keydown=(event:KeyboardEvent)=>{if(options.canInteract?.()===false||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||doc.getSelection()?.toString()||document.querySelector('[aria-modal="true"]'))return;if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();void api.turn(event.key==='ArrowRight'?1:-1).catch(()=>{});}};
      doc.addEventListener('click',click);doc.addEventListener('keydown',keydown);owned.cleanups.push(()=>{doc.removeEventListener('click',click);doc.removeEventListener('keydown',keydown);});
      await Promise.all([...doc.images].map(image=>image.decode().catch(()=>{})));await doc.fonts.ready;
     });
    }}
    const corner=document.createElement('div');corner.className='reader-turn-corner';corner.setAttribute('aria-hidden','true');corner.style.cssText='position:absolute;bottom:0;width:38px;height:70px;z-index:4;cursor:grab;'+(side===0?'left:0':'right:0');page.appendChild(corner);
   }
   record.element.dataset.readerSlot=String(pages.length);wanted.set(key,record);pages.push(record.element);
  }
  alive();const existing=turner;
  if(existing)existing.stage(pages);
  else turner=createPageTurner(view,{width,height,reducedMotion:!settings.animation,pages,enabled:options.canInteract,onError:options.onError,onCommit:(direction,requested)=>{
   const commit=async()=>{alive();const before=spot,retained=shownPages;try{const target=await move(spot,direction);if(target)spot=target;await render();if(target)options.onTurn?.();}catch(error){spot=before;if(!disposed){const keep=new Set(retained);for(const [key,page] of pageViews)if(!keep.has(page.element)){releasePage(page);pageViews.delete(key);}retained.forEach((page,index)=>page.dataset.readerSlot=String(index));turner?.rebase(retained);}throw error;}};return requested?commit():serial(commit);
  }});
  try{await Promise.all([...wanted.values()].map(page=>page.loaded));alive();if(revision!==viewGeneration)return;if(existing)existing.rebase(pages);}
  catch(error){for(const [key,page] of wanted)if(!page.element.classList.contains('stf__item')){releasePage(page);pageViews.delete(key);}throw error;}
  shownPages=pages;for(const [key,page] of pageViews)if(!wanted.has(key)){releasePage(page);pageViews.delete(key);}
  const cfi=pageCfi(current,spot.page);position={cfi,sectionHref:current.section.href,sectionLabel:current.frame.contentDocument!.title.trim().slice(0,160)||'正文',progress:Math.min(1,(spot.section+Math.min(1,(spot.page+2)/current.count))/sections.length)};options.onPosition(position);
  const keep=new Set([spot.section,previous?.section,next?.section]);for(const [index,ch] of chapters)if(!keep.has(index)){ch.frame.remove();ch.resources.dispose();layouts.delete(ch.html);chapters.delete(index);}
  host.dataset.canPrevious=String(Boolean(previous));host.dataset.canNext=String(Boolean(next));
 };
 const serial=(operation:()=>Promise<void>)=>{const result=queue.then(operation);queue=result.catch(()=>{});return result;};
 const api:EpubEngine={toc:convert(toc),position:()=>position,
  go(target){return serial(async()=>{alive();let index=0,page=0;if(target.startsWith('epubcfi(')){const parsed=new EpubCFI(target);index=sections.findIndex(s=>s.index===parsed.spinePos);if(index<0)return;page=cfiPage(await chapter(index),target);}else{const [href,fragment]=target.split('#');index=sections.findIndex(s=>decodeURIComponent(s.href)===decodeURIComponent(href));if(index<0)return;if(fragment){const ch=await chapter(index),el=ch.frame.contentDocument!.getElementById(fragment);if(el)page=Math.floor(el.getBoundingClientRect().left/width);}}spot={section:index,page:Math.floor(page/2)*2};await render();});},
  turn(direction){return serial(async()=>{alive();if(options.canInteract?.()===false)return;if(!(await move(spot,direction)))return;await turner?.request(direction);});},
  configure(next){return serial(async()=>{alive();const old=position?.cfi;settings={...next};turner?.dispose();turner=null;if(!view.isConnected)host.appendChild(view);for(const page of pageViews.values())releasePage(page);pageViews.clear();shownPages=[];view.replaceChildren();layouts.clear();({width,height}=dimensions());for(const ch of chapters.values()){ch.frame.remove();ch.resources.dispose();}chapters.clear();if(old)spot.page=Math.floor(cfiPage(await chapter(spot.section),old)/2)*2;await render();});},
  dispose(){if(disposed)return;disposed=true;turner?.dispose();for(const page of pageViews.values())releasePage(page);pageViews.clear();shownPages=[];layouts.clear();for(const ch of chapters.values()){ch.frame.remove();ch.resources.dispose();}chapters.clear();view.remove();archive.dispose();book.destroy();signal.removeEventListener('abort',api.dispose);}
 };
 signal.addEventListener('abort',api.dispose,{once:true});try{await render();return api;}catch(e){api.dispose();throw e;}
}
