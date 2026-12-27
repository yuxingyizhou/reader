import {Book,EpubCFI} from 'epubjs';
import type Section from 'epubjs/types/section';
import type {ReaderArchive} from './archive';
import {resolveReaderPath} from './archive';
import {createReaderResources,sanitizeReaderHtml} from './sanitize';
import type {ReaderResources} from './reader-css';
import {ReaderError,type ReaderPosition,type ReaderSettings,type ReaderTocItem,type ReaderSearchResult,type ReaderPositionMeta,type ReaderDocumentContext} from './types';
import {createPageTurner} from './page-turner';
import type {ReaderInteraction} from './interaction';
import type {ReaderAnchor} from './state-types';
import {navigationDocument,chapterText,textRange,textOffset} from './navigation-text';
type Chapter={section:Section;html:string;frame:HTMLIFrameElement;count:number;resources:ReaderResources};
type Spot={section:number;page:number};
type PageView={element:HTMLElement;loaded:Promise<void>;cleanups:(()=>void)[];disposed:boolean};
export interface EpubEngine{toc:ReaderTocItem[];go(target:string,options?:{remember?:boolean;cause?:'restore'|'navigate'}):Promise<void>;goAnchor(anchor:ReaderAnchor):Promise<boolean>;seek(progress:number):Promise<void>;changeChapter(direction:-1|1):Promise<void>;back():Promise<void>;search(query:string,options?:{signal?:AbortSignal;onProgress?:(done:number,total:number)=>void}):Promise<ReaderSearchResult[]>;turn(direction:-1|1):Promise<void>;configure(settings:ReaderSettings):Promise<void>;position():ReaderPosition|null;dispose():void;}
export async function createEpubEngine(options:{host:HTMLElement;archive:ReaderArchive;settings:ReaderSettings;signal:AbortSignal;onPosition:(position:ReaderPosition,meta?:ReaderPositionMeta)=>void;onDocument:(doc:Document,context?:ReaderDocumentContext)=>()=>void;onError?:(error:unknown)=>void;onTurn?:()=>void;canInteract?:()=>boolean;interaction?:ReaderInteraction}):Promise<EpubEngine>{
 const {host,archive,signal}=options;let disposed=false,settings={...options.settings},spot:Spot={section:0,page:0},position:ReaderPosition|null=null,turner:ReturnType<typeof createPageTurner>|null=null,queue=Promise.resolve();
 let pendingTurns=0;
 let progressBoundary:0|1|null=null;
 const history:string[]=[],weights=new Map<number,number>();let navPath=archive.packagePath;
 const pageViews=new Map<string,PageView>(),layouts=new Map<string,string>();
 const chapters=new Map<number,Chapter>(),manifest=new Map<string,string>(),root='https://reader.invalid/',decoder=new TextDecoder();
 const xml=(source:string)=>{if(/<!ENTITY|<!DOCTYPE[^>]*(?:\[|SYSTEM|PUBLIC)/i.test(source))throw new ReaderError('INVALID_EPUB');const doc=new DOMParser().parseFromString(source,'application/xml');if(doc.querySelector('parsererror'))throw new ReaderError('INVALID_EPUB');return doc;};
 try{const packageDoc=xml(decoder.decode(await archive.read(archive.packagePath)));
 for(const item of packageDoc.querySelectorAll('manifest > item')){const path=resolveReaderPath(archive.packagePath,item.getAttribute('href')||'');if(path)manifest.set(path,item.getAttribute('media-type')||'');}
 if(!manifest.size)throw new ReaderError('INVALID_EPUB');
 for(const item of packageDoc.querySelectorAll('manifest > item')){if((item.getAttribute('properties')||'').split(/\s+/).includes('nav')||item.getAttribute('media-type')==='application/x-dtbncx+xml'){const path=resolveReaderPath(archive.packagePath,item.getAttribute('href')||'');if(!path)throw new ReaderError('INVALID_EPUB');if((item.getAttribute('properties')||'').split(/\s+/).includes('nav'))navPath=path;else if(navPath===archive.packagePath)navPath=path;xml(decoder.decode(await archive.read(path)));}}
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
 const sectionPaths=sections.map(section=>resolveReaderPath(archive.packagePath,section.href)!);
 const normalized=(target:string,base=archive.packagePath)=>{
  const direct=target.split('#')[0];
  if(sectionPaths.includes(direct))return target;
  return resolveReaderPath(base,target);
 };
 const convert=(items:typeof toc):ReaderTocItem[]=>items.map(item=>{
  const path=normalized(item.href,navPath),index=sectionPaths.indexOf(path?.split('#')[0]||'');
  return {id:item.id,label:item.label.trim(),href:index<0?item.href:sections[index].href+(path?.includes('#')?'#'+path.split('#')[1]:''),children:convert((item.subitems||[]) as typeof toc)};
 });
 const navigation=convert(toc),flatToc:ReaderTocItem[]=[];
 const flatten=(items:ReaderTocItem[])=>{for(const item of items){flatToc.push(item);flatten(item.children);}};flatten(navigation);
 // Keep directory order (including children), but collapse aliases with exactly
 // the same decoded target. The public TOC retains the publisher's full tree.
 const tocKeys=new Set<string>(),tocValidity=new Map<string,boolean>();
 const chapterItems=flatToc.flatMap(item=>{
  const path=normalized(item.href),section=sectionPaths.indexOf(path?.split('#')[0]||'');if(section<0)return [];
  const encoded=path?.split('#')[1];let fragment=encoded||'';try{fragment=decodeURIComponent(fragment);}catch{}const key=section+':'+fragment;
  if(tocKeys.has(key))return [];tocKeys.add(key);return [{item,section,fragment,key}];
 });
 const alive=()=>{signal.throwIfAborted();if(disposed)throw new DOMException('Disposed','AbortError');};
 const leaves=()=>settings.pageMode==='single'?1:2;
 const phoneLayout=()=>host.closest<HTMLElement>('.room-book-reader')?.dataset.mobile==='true';
 const pageInset=()=>phoneLayout()
  ? (settings.margin==='compact'?12:settings.margin==='wide'?28:20)
  : (settings.margin==='compact'?20:settings.margin==='wide'?52:34);
 const dimensions=()=>{
  const phone=phoneLayout();
  const availableHeight=parseFloat(getComputedStyle(host).getPropertyValue('--reader-height'))||window.innerHeight-150;
  const height=Math.max(phone?180:360,Math.min(1440,availableHeight));
  if(phone)return {width:Math.max(180,Math.floor(Math.min(680,host.clientWidth||window.innerWidth))),height};
  return {width:Math.max(240,Math.floor(Math.min(leaves()===1?840:2160,host.clientWidth||1000,height*.95*leaves())/leaves())),height};
 };
 let {width,height}=dimensions();
 const frameHtml=(html:string,page:number)=>{let prepared=layouts.get(html);if(!prepared){const doc=new DOMParser().parseFromString(html,'text/html'),style=doc.createElement('style'),pad=pageInset(),night=settings.theme==='night';style.textContent=`html{margin:0!important;padding:0!important;overflow:hidden!important;background:transparent!important;color:${night?'#ded4bd':'#383b32'}!important}${phoneLayout()?'html{-webkit-text-size-adjust:100%;text-size-adjust:100%}':''}body{box-sizing:content-box!important;margin:${pad}px!important;padding:0!important;width:${width-pad*2}px!important;height:${height-pad*2}px!important;column-width:${width-pad*2}px!important;column-gap:${pad*2}px!important;column-fill:auto!important;max-width:none!important;min-width:0!important;overflow:visible!important;background:transparent!important;transform:translateX(var(--reader-page-offset,0px))!important;font-family:${settings.font==='sans'?'system-ui,"Microsoft YaHei",sans-serif':'"Noto Serif SC","Songti SC",SimSun,serif'}!important;font-size:${settings.fontSize}px!important;line-height:${settings.lineHeight}!important;text-align:justify!important;word-wrap:break-word!important}p,div,span,li{font-size:inherit!important;line-height:inherit!important;color:inherit!important}p{orphans:2;widows:2}${settings.paragraphSpacing!==undefined?'p{margin-block:0 '+settings.paragraphSpacing+'em!important}':''}${settings.indent!==undefined?'p{text-indent:'+(settings.indent?'2em':'0')+'!important}':''}@media (pointer:coarse){html,body{touch-action:pan-y pinch-zoom}p{margin-block:0 ${settings.paragraphSpacing??.75}em!important}}img,svg{max-width:100%!important;max-height:${height-pad*2}px!important;object-fit:contain}img[data-reader-note]{display:inline-block!important;width:.9em!important;height:.9em!important;vertical-align:.25em!important;margin:0 .1em!important;float:none!important}table,pre{max-width:100%!important;white-space:pre-wrap!important;overflow-wrap:anywhere}pre,code{font-family:ui-monospace,Consolas,monospace!important;text-indent:0!important}pre{white-space:pre-wrap!important;overflow-wrap:anywhere!important}table{table-layout:fixed;border-collapse:collapse;width:100%!important}td,th{overflow-wrap:anywhere!important}h1,h2,h3{break-after:avoid;font-size:1.35em!important}a{color:inherit;text-decoration:underline;cursor:pointer}`;doc.head.appendChild(style);doc.documentElement.removeAttribute('style');prepared=doc.documentElement.outerHTML;layouts.set(html,prepared);}return '<!doctype html>'+prepared.replace('<html','<html style="--reader-page-offset:-'+page*width+'px"');};
 const frame=async(html:string,page:number)=>{alive();const f=document.createElement('iframe');f.title='书籍正文';f.setAttribute('sandbox','allow-same-origin');f.style.cssText=`border:0;width:${width}px;height:${height}px;display:block;background:transparent`;f.srcdoc=frameHtml(html,page);const loaded=new Promise<void>((resolve,reject)=>{const abort=()=>{f.remove();reject(new DOMException('Cancelled','AbortError'));};signal.addEventListener('abort',abort,{once:true});const finish=(error?:unknown)=>{signal.removeEventListener('abort',abort);f.onload=f.onerror=null;if(error)reject(error);else resolve();};f.onload=()=>finish();f.onerror=()=>finish(new ReaderError('INVALID_EPUB'));if(signal.aborted)abort();});return {frame:f,loaded};};
 const chapter=async(index:number):Promise<Chapter>=>{alive();const existing=chapters.get(index);if(existing)return existing;const section=sections[index],path=resolveReaderPath(archive.packagePath,section.href);if(!path)throw new ReaderError('INVALID_EPUB');const resources=createReaderResources(archive,manifest);let f:HTMLIFrameElement|null=null;
  try{const html=await sanitizeReaderHtml(decoder.decode(await archive.read(path)),path,resources),made=await frame(html,0);f=made.frame;
   // The transformed reader contains fixed frames. Without a top inset their
   // static position follows the visible pages and extends the scroll range.
   Object.assign(f.style,{position:'fixed',top:'0',left:'-20000px',visibility:'hidden'});
   f.inert=true;
   host.appendChild(f);await made.loaded;await Promise.all([...f.contentDocument!.images].map(img=>img.decode().catch(()=>{})));await f.contentDocument!.fonts.ready;alive();const body=f.contentDocument!.body,count=Math.max(1,Math.ceil((body.scrollWidth+pageInset()*2)/width));const value={section,html,frame:f,count,resources};chapters.set(index,value);return value;}catch(e){f?.remove();resources.dispose();throw e;}
 };
 const move=async(from:Spot,direction:-1|1):Promise<Spot|null>=>{const current=await chapter(from.section),page=from.page+direction*leaves();if(page>=0&&page<current.count)return {section:from.section,page};const next=from.section+direction;if(next<0||next>=sections.length)return null;const other=await chapter(next);return {section:next,page:direction===1?0:Math.floor((other.count-1)/leaves())*leaves()};};
 const pageCfi=(ch:Chapter,page:number)=>{const doc=ch.frame.contentDocument!,walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);let node:Node|null;const range=doc.createRange(),left=page*width;
  while((node=walker.nextNode())){if(!node.textContent?.trim())continue;range.selectNodeContents(node);const rects=[...range.getClientRects()];if(!rects.some(rect=>rect.right>left&&rect.left<left+width))continue;let lo=0,hi=node.textContent.length-1;while(lo<hi){const mid=Math.floor((lo+hi)/2);range.setStart(node,mid);range.setEnd(node,mid+1);if(range.getBoundingClientRect().left<left)lo=mid+1;else hi=mid;}range.setStart(node,lo);range.collapse(true);return new EpubCFI(range,ch.section.cfiBase).toString();}
  return new EpubCFI(doc.body,ch.section.cfiBase).toString();};
 // At a column break a collapsed caret may sit at the previous column's end.
 // Measure its character, as pageCfi does, to restore the intended page.
 const cfiPage=(ch:Chapter,cfi:string)=>{try{const range=new EpubCFI(cfi).toRange(ch.frame.contentDocument!);range.collapse(true);if(range.collapsed&&range.startContainer.nodeType===Node.TEXT_NODE&&range.startOffset<(range.startContainer.textContent?.length||0))range.setEnd(range.startContainer,range.startOffset+1);return Math.max(0,Math.min(ch.count-1,Math.floor(range.getBoundingClientRect().left/width)));}catch{return 0;}};
 let viewGeneration=0,shownPages:HTMLElement[]=[];
 const view=document.createElement('div');view.className='reader-paper-stage';host.appendChild(view);
 const releasePage=(page:PageView)=>{page.disposed=true;for(const cleanup of page.cleanups)cleanup();page.cleanups=[];page.element.remove();};
 const render=async(cause:ReaderPositionMeta['cause']='navigate')=>{
  alive();const revision=++viewGeneration,current=await chapter(spot.section),previous=await move(spot,-1),next=await move(spot,1),previousChapter=await chapterNeighbor(-1,current),nextChapter=await chapterNeighbor(1,current),wanted=new Map<string,PageView>(),pages:HTMLElement[]=[];
  for(const [windowIndex,spread] of [previous,spot,next].entries())for(let side=0;side<leaves();side++){
   const pageNo=spread?spread.page+side:side,key=spread?`${spread.section}:${pageNo}`:`empty:${windowIndex}:${side}`;
   let record=pageViews.get(key);
   if(!record){
    const page=document.createElement('div');page.className='reader-page';page.dataset.density='soft';record={element:page,loaded:Promise.resolve(),cleanups:[],disposed:false};pageViews.set(key,record);
    if(spread){const ch=await chapter(spread.section);if(pageNo<ch.count){
     const made=await frame(ch.html,pageNo);page.appendChild(made.frame);const owned=record;
     record.loaded=made.loaded.then(async()=>{
      if(disposed||owned.disposed)return;const doc=made.frame.contentDocument!;owned.cleanups.push(options.onDocument(doc,{doc,frame:made.frame,pageElement:page,sectionHref:ch.section.href,sectionIndex:spread.section,sectionLabel:chapterLabel(spread.section,ch,pageNo),cfiBase:ch.section.cfiBase,pageIndex:pageNo,pageWidth:width,pageHeight:height,layoutKey:ch}));if(turner)owned.cleanups.push(turner.bindFrame(made.frame));
      const click=(event:MouseEvent)=>{const a=(event.target as Element)?.closest?.('a');if(!a)return;event.preventDefault();const target=a.getAttribute('data-reader-target'),external=a.getAttribute('data-reader-external');if(target){void api.go(target).catch(error=>options.onError?.(error));}else if(external&&event.isTrusted&&/^https?:\/\//i.test(external))window.open(external,'_blank','noopener,noreferrer');};
      const keydown=(event:KeyboardEvent)=>{if(options.canInteract?.()===false||options.interaction?.canTurn('keyboard')===false||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||doc.getSelection()?.toString()||turner?.hasSelection()||document.querySelector('[aria-modal="true"],dialog[open]'))return;if((event.target as Element)?.closest?.('input,textarea,select,[contenteditable="true"]'))return;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key)){event.preventDefault();if(event.repeat)return;host.closest<HTMLElement>(".reader-surface")?.focus({preventScroll:true});void api.turn(['ArrowRight','ArrowDown','PageDown'].includes(event.key)?1:-1).catch(()=>{});}};
      doc.addEventListener('click',click);doc.addEventListener('keydown',keydown);owned.cleanups.push(()=>{doc.removeEventListener('click',click);doc.removeEventListener('keydown',keydown);});
      await Promise.all([...doc.images].map(image=>image.decode().catch(()=>{})));await doc.fonts.ready;
     });
    }}
    for(const edge of leaves()===1?['left','right']:[side===0?'left':'right']){const corner=document.createElement('div');corner.className='reader-turn-corner';corner.setAttribute('aria-hidden','true');corner.style.cssText='position:absolute;bottom:0;width:38px;height:70px;z-index:4;cursor:grab;'+edge+':0';page.appendChild(corner);}
   }
   record.element.dataset.readerSlot=String(pages.length);wanted.set(key,record);pages.push(record.element);
  }
  alive();const existing=turner;
  if(existing)existing.stage(pages);
  else turner=createPageTurner(view,{width,height,single:leaves()===1,reducedMotion:!settings.animation,pages,enabled:options.canInteract,interaction:options.interaction,canTurn:direction=>host.dataset[direction===1?'canNext':'canPrevious']!=='false',onTap:direction=>{void api.turn(direction).catch(error=>options.onError?.(error));},onError:options.onError,onCommit:(direction,requested)=>{
   const commit=async()=>{alive();const before=spot,retained=shownPages,boundary=progressBoundary;if(options.canInteract?.()===false||options.interaction?.canTurn('commit')===false||document.querySelector('[aria-modal="true"],dialog[open]')){restore(before,retained,boundary);return;}try{const target=await move(spot,direction);if(target){spot=target;progressBoundary=null;}await render('turn');if(target)options.onTurn?.();}catch(error){if(!disposed)restore(before,retained,boundary);throw error;}};return requested?commit():serial(commit);
  }});
  try{await Promise.all([...wanted.values()].map(page=>page.loaded));alive();if(revision!==viewGeneration)return;if(existing)existing.rebase(pages);}
  catch(error){for(const [key,page] of wanted)if(!page.element.classList.contains('stf__item')){releasePage(page);pageViews.delete(key);}throw error;}
  shownPages=pages;for(const [key,page] of pageViews)if(!wanted.has(key)){releasePage(page);pageViews.delete(key);}
  const cfi=pageCfi(current,spot.page),doc=current.frame.contentDocument!,text=chapterText(doc),label=chapterLabel(spot.section,current,spot.page);
  const known=[...weights.values()],average=known.length?known.reduce((a,b)=>a+b,0)/known.length:1;
  const values=sections.map((_,index)=>weights.get(index)||average),total=values.reduce((a,b)=>a+b,0);
  let fraction=spot.page/Math.max(1,current.count-1);
  try{if(text.text.trim())fraction=textOffset(text.nodes,new EpubCFI(cfi).toRange(doc))/Math.max(1,text.text.length);}catch{}
  const progress=progressBoundary??(!previous?0:!next?1:(values.slice(0,spot.section).reduce((a,b)=>a+b,0)+values[spot.section]*fraction)/total);
  position={cfi,sectionHref:current.section.href,sectionLabel:label,tocHref:chapterEntry(spot.section,doc,spot.page)?.href,progress,sectionIndex:spot.section,sectionCount:sections.length,pageIndex:spot.page,pageCount:current.count,canPrevious:Boolean(previous),canNext:Boolean(next),canPreviousChapter:Boolean(previousChapter),canNextChapter:Boolean(nextChapter),canBack:history.length>0,excerpt:text.text.slice(Math.floor(fraction*text.text.length),Math.floor(fraction*text.text.length)+120).replace(/\s+/g,' ').trim()};options.onPosition(position,{cause});
  const keep=new Set([spot.section,previous?.section,next?.section]);for(const [index,ch] of chapters)if(!keep.has(index)){ch.frame.remove();ch.resources.dispose();layouts.delete(ch.html);chapters.delete(index);}
  host.dataset.canPrevious=String(Boolean(previous));host.dataset.canNext=String(Boolean(next));
 };
 const serial=<T,>(operation:()=>Promise<T>)=>{const result=queue.then(operation);queue=result.then(()=>{},()=>{});return result;};
 const chapterEntry=(index:number,doc?:Document,page?:number,range?:Range)=>{
  const items=chapterItems.filter(value=>value.section===index).map(value=>value.item);
  let entry=items.find(item=>!item.href.includes('#'));const seenPages=new Set<number>(entry?[0]:[]);
  if(doc){for(const item of items){
   const fragment=item.href.split('#')[1];if(!fragment)continue;const element=doc.getElementById(decodeFragment(fragment));if(!element)continue;
   if(page!==undefined){const destination=Math.floor(element.getBoundingClientRect().left/width/leaves())*leaves();if(seenPages.has(destination))continue;seenPages.add(destination);}
   const reached=range?element.contains(range.startContainer)||Boolean(element.compareDocumentPosition(range.startContainer)&Node.DOCUMENT_POSITION_FOLLOWING):page!==undefined&&Math.floor(element.getBoundingClientRect().left/width)<=page+leaves()-1;
   if(reached)entry=item;
  }}return entry;
 };
 const fallbackLabel=(index:number,doc?:Document)=>doc?.querySelector('h1,h2,h3')?.textContent?.trim().slice(0,160)||doc?.title.trim().slice(0,160)||`第 ${index+1} 章`;
 const chapterLabel=(index:number,ch?:Chapter,page=0)=>chapterEntry(index,ch?.frame.contentDocument||undefined,page)?.label||fallbackLabel(index,ch?.frame.contentDocument||undefined);
 const decodeFragment=(value:string)=>{try{return decodeURIComponent(value);}catch{return value;}};
 const restore=(before:Spot,retained:HTMLElement[],boundary:0|1|null=progressBoundary)=>{
  spot=before;progressBoundary=boundary;
  const keep=new Set(retained);for(const [key,page] of pageViews)if(!keep.has(page.element)){releasePage(page);pageViews.delete(key);}
  const sectionsToKeep=new Set([...pageViews.keys()].filter(key=>!key.startsWith('empty:')).map(key=>Number(key.split(':')[0])));sectionsToKeep.add(before.section);
  for(const [index,ch] of chapters)if(!sectionsToKeep.has(index)){ch.frame.remove();ch.resources.dispose();layouts.delete(ch.html);chapters.delete(index);}
  retained.forEach((page,index)=>page.dataset.readerSlot=String(index));turner?.rebase(retained);
 };
 const jump=async(target:Spot,remember=true,boundary:0|1|null=null,cause:ReaderPositionMeta['cause']='navigate')=>{
  alive();const before=spot,retained=shownPages,old=position,oldHistory=[...history],oldBoundary=progressBoundary;
  const ch=await chapter(target.section);target.page=Math.max(0,Math.min(ch.count-1,Math.floor(target.page/leaves())*leaves()));
  const same=target.section===spot.section&&target.page===spot.page;if(same&&boundary===oldBoundary)return;
  if(!same&&remember&&position){history.push(position.cfi);if(history.length>100)history.shift();}
  try{spot=target;progressBoundary=boundary;await render(cause);}catch(error){history.splice(0,history.length,...oldHistory);position=old;restore(before,retained,oldBoundary);throw error;}
 };
 const targetSpot=async(target:string):Promise<Spot|null>=>{
  if(target.startsWith('epubcfi(')){
   const parsed=new EpubCFI(target),index=sections.findIndex(section=>section.index===parsed.spinePos);if(index<0)return null;
   const mobile=/\[reader-offset-(\d{1,7})\]/.exec(target);
   if(mobile){
    const ch=await chapter(index),doc=ch.frame.contentDocument!,text=chapterText(doc);
    const fraction=Math.min(1,Number(mobile[1])/1000000);
    if(!text.text.trim())return {section:index,page:Math.floor(fraction*Math.max(0,ch.count-1))};
    const range=textRange(doc,text.nodes,Math.round(fraction*text.text.length));
    return {section:index,page:cfiPage(ch,new EpubCFI(range,ch.section.cfiBase).toString())};
   }
   return {section:index,page:cfiPage(await chapter(index),target)};
  }
  const path=normalized(target),index=sectionPaths.indexOf(path?.split('#')[0]||'');if(index<0)return null;
  const fragment=path?.split('#')[1],ch=await chapter(index),element=fragment?ch.frame.contentDocument!.getElementById(decodeFragment(fragment)):null;
  return {section:index,page:element?Math.floor(element.getBoundingClientRect().left/width):0};
 };
 const readText=async(index:number)=>navigationDocument(decoder.decode(await archive.read(sectionPaths[index])));
 // Validate only directory targets we need. Off-screen fragments are checked
 // in inert DOM and cached as booleans, without rendering more chapter frames.
 const validChapterItem=async(entry:typeof chapterItems[number],current:Chapter)=>{
  if(!entry.fragment)return true;
  const known=tocValidity.get(entry.key);if(known!==undefined)return known;
  try{const doc=entry.section===spot.section?current.frame.contentDocument!:await readText(entry.section);
   alive();const valid=Boolean(doc.getElementById(entry.fragment));tocValidity.set(entry.key,valid);return valid;
  }catch(error){alive();if(error instanceof DOMException&&error.name==='AbortError')throw error;tocValidity.set(entry.key,false);return false;}
 };
 const chapterNeighbor=async(direction:-1|1,current:Chapter):Promise<string|Spot|null>=>{
  const active=chapterEntry(spot.section,current.frame.contentDocument!,spot.page),activeIndex=chapterItems.findIndex(entry=>entry.item===active);
  let cursor=activeIndex>=0?activeIndex+direction:direction===1?chapterItems.findIndex(entry=>entry.section>=spot.section):chapterItems.reduce((last,entry,index)=>entry.section<=spot.section?index:last,-1);
  for(;cursor>=0&&cursor<chapterItems.length;cursor+=direction){
   const entry=chapterItems[cursor];if(!(await validChapterItem(entry,current)))continue;
   if(entry.section===spot.section){
    const element=entry.fragment?current.frame.contentDocument!.getElementById(entry.fragment):current.frame.contentDocument!.body;
    const page=entry.fragment?Math.floor(element!.getBoundingClientRect().left/width/leaves())*leaves():0;
    if(page===spot.page)continue;
   }
   return entry.item.href;
  }
  // A missing or wholly invalid directory still gets useful spine controls.
  if(activeIndex>=0)return null;
  for(const entry of chapterItems)if(await validChapterItem(entry,current))return null;
  const section=spot.section+direction;return section>=0&&section<sections.length?{section,page:0}:null;
 };
 const weight=(index:number,doc:Document,text:string)=>{const value=Math.max(1,text.length,doc.querySelectorAll('img,svg').length*800);weights.set(index,value);return value;};
 const yieldTask=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
 const ensureWeights=async()=>{for(let index=0;index<sections.length;index++){alive();if(!weights.has(index)){const doc=await readText(index);weight(index,doc,chapterText(doc).text);await yieldTask();}}};
 const clearLayout=()=>{turner?.dispose();turner=null;for(const page of pageViews.values())releasePage(page);pageViews.clear();shownPages=[];view.replaceChildren();if(!view.isConnected)host.appendChild(view);layouts.clear();};
 const api:EpubEngine={toc:navigation,position:()=>position,
  go(target,config){return serial(async()=>{alive();const next=await targetSpot(target);if(next)await jump(next,config?.remember!==false,null,config?.cause||'navigate');});},
  goAnchor(anchor){return serial(async()=>{alive();const index=sections.findIndex(section=>section.href===anchor.sectionHref);if(index<0)return false;const cached=chapters.has(index),ch=await chapter(index),{resolveReaderAnchor}=await import('./annotation-anchor');alive();const range=resolveReaderAnchor({doc:ch.frame.contentDocument!,sectionHref:ch.section.href},anchor);if(!range){if(!cached){ch.frame.remove();ch.resources.dispose();layouts.delete(ch.html);chapters.delete(index);}return false;}const cfi=new EpubCFI(range,ch.section.cfiBase).toString();await jump({section:index,page:cfiPage(ch,cfi)});return true;});},
  seek(progress){return serial(async()=>{
   alive();if(!Number.isFinite(progress))return;await ensureWeights();const value=Math.max(0,Math.min(1,progress));
   if(value===0){await jump({section:0,page:0},true,0);return;}
   if(value===1){const section=sections.length-1;await jump({section,page:(await chapter(section)).count-1},true,1);return;}
   const total=[...weights.values()].reduce((a,b)=>a+b,0);let offset=value*total,index=0;
   while(index<sections.length-1&&offset>=weights.get(index)!){offset-=weights.get(index)!;index++;}
   const ch=await chapter(index),text=chapterText(ch.frame.contentDocument!);
   const range=textRange(ch.frame.contentDocument!,text.nodes,Math.min(text.text.length,Math.round(offset/weights.get(index)!*text.text.length)));
   await jump({section:index,page:text.text.trim()?cfiPage(ch,new EpubCFI(range,ch.section.cfiBase).toString()):Math.floor(offset/weights.get(index)!*ch.count)});
  });},
  changeChapter(direction){return serial(async()=>{alive();const target=await chapterNeighbor(direction,await chapter(spot.section));if(typeof target==='string'){const next=await targetSpot(target);if(next)await jump(next);}else if(target)await jump(target);});},
  back(){return serial(async()=>{alive();const cfi=history.at(-1);if(!cfi)return;const target=await targetSpot(cfi);if(!target)return;history.pop();try{await jump(target,false);if(position){position={...position,canBack:history.length>0};options.onPosition(position,{cause:'navigate'});}}catch(error){history.push(cfi);throw error;}});},
  async search(query,config){
   const needle=query.trim();if(!needle)return [];const matches:ReaderSearchResult[]=[];
   const check=()=>{alive();config?.signal?.throwIfAborted();};check();
   // Escape each regex metacharacter: the query remains a literal, while Unicode
   // case folding retains the original match offsets.
   const escaped=needle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),pattern=new RegExp(escaped,'giu');
   for(let index=0;index<sections.length;index++){
    check();const doc=await readText(index);check();const {nodes,text}=chapterText(doc);weight(index,doc,text);pattern.lastIndex=0;let match:RegExpExecArray|null;
    while((match=pattern.exec(text))&&matches.length<200){
     check();const range=textRange(doc,nodes,match.index,match[0].length);
     matches.push({cfi:new EpubCFI(range,sections[index].cfiBase).toString(),sectionHref:sections[index].href,sectionLabel:chapterEntry(index,doc,undefined,range)?.label||fallbackLabel(index,doc),excerpt:text.slice(Math.max(0,match.index-45),match.index+match[0].length+75).replace(/\s+/g,' ').trim()});
    }
    config?.onProgress?.(index+1,sections.length);check();if(matches.length>=200)break;await yieldTask();
   }
   return matches;
  },
  turn(direction){
   // Complete an interrupted curl, then render queued moves in order without animation lag.
   turner?.finishRequested();
   pendingTurns++;
   return serial(async()=>{
    try{
     alive();
     if(options.canInteract?.()===false||options.interaction?.canTurn('button')===false)return;
     if(await move(spot,direction))await turner?.request(direction,pendingTurns>1);
    }finally{pendingTurns--;}
   });
  },
  configure(next){return serial(async()=>{
   alive();const old=position?.cfi,oldSettings=settings,oldSpot=spot,oldChapters=new Map(chapters),oldWidth=width,oldHeight=height;
   clearLayout();chapters.clear();settings={...next};({width,height}=dimensions());
   try{if(old)spot={section:spot.section,page:Math.floor(cfiPage(await chapter(spot.section),old)/leaves())*leaves()};await render('reflow');for(const ch of oldChapters.values()){ch.frame.remove();ch.resources.dispose();}}
   catch(error){
    if(disposed||signal.aborted){for(const ch of oldChapters.values()){ch.frame.remove();ch.resources.dispose();}throw error;}
    clearLayout();for(const ch of chapters.values()){ch.frame.remove();ch.resources.dispose();}chapters.clear();for(const [index,ch] of oldChapters)chapters.set(index,ch);settings=oldSettings;width=oldWidth;height=oldHeight;spot=oldSpot;await render('reflow');throw error;
   }
  });},
  dispose(){if(disposed)return;disposed=true;history.length=0;weights.clear();tocValidity.clear();turner?.dispose();for(const page of pageViews.values())releasePage(page);pageViews.clear();shownPages=[];layouts.clear();for(const ch of chapters.values()){ch.frame.remove();ch.resources.dispose();}chapters.clear();view.remove();archive.dispose();book.destroy();signal.removeEventListener('abort',api.dispose);}
 };
 signal.addEventListener('abort',api.dispose,{once:true});try{await render('initial');return api;}catch(e){api.dispose();throw e;}
}
