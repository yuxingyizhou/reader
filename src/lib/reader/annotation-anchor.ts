import {EpubCFI} from 'epubjs';
import type {ReaderDocumentContext} from './types';
import type {ReaderAnchor} from './state-types';
import {chapterText,textRange} from './navigation-text';
const indexes=new WeakMap<Document,ReturnType<typeof chapterText>>();
const index=(doc:Document)=>{let text=indexes.get(doc);if(!text){text=chapterText(doc);indexes.set(doc,text);}return text;};
export function captureReaderSelection(context:ReaderDocumentContext):{anchor:ReaderAnchor;rects:DOMRectReadOnly[]}|null{
 const {doc}=context,selection=doc.getSelection();if(!selection||selection.isCollapsed||!selection.rangeCount)return null;
 const range=selection.getRangeAt(0);if(!doc.body.contains(range.commonAncestorContainer))return null;
 const quote=range.toString();if(!quote.trim()||quote.length>4000)return null;
 const prefix=doc.createRange();prefix.selectNodeContents(doc.body);prefix.setEnd(range.startContainer,range.startOffset);const offset=prefix.toString().length,text=index(doc).text;
 try{return {anchor:{cfi:new EpubCFI(range,context.cfiBase).toString(),sectionHref:context.sectionHref,sectionIndex:context.sectionIndex,quote,prefix:text.slice(Math.max(0,offset-120),offset),suffix:text.slice(offset+quote.length,offset+quote.length+120)},rects:[...range.getClientRects()].filter(r=>r.width>0&&r.height>0)};}catch{return null;}
}
export function resolveReaderAnchor(context:Pick<ReaderDocumentContext,'doc'|'sectionHref'>,anchor:ReaderAnchor):Range|null{
 if(anchor.sectionHref!==context.sectionHref)return null;
 try{const range=new EpubCFI(anchor.cfi).toRange(context.doc);if(range&&!range.collapsed&&range.toString()===anchor.quote)return range;}catch{/* The exact quote/context fallback must be unique. */}
 const {text,nodes}=index(context.doc);let at=-1,match=-1;
 while((at=text.indexOf(anchor.quote,at+1))!==-1){if(anchor.prefix&&text.slice(Math.max(0,at-anchor.prefix.length),at)!==anchor.prefix)continue;if(anchor.suffix&&text.slice(at+anchor.quote.length,at+anchor.quote.length+anchor.suffix.length)!==anchor.suffix)continue;if(match!==-1)return null;match=at;}
 return match<0?null:textRange(context.doc,nodes,match,anchor.quote.length);
}
