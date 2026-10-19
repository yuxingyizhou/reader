import {sanitizeReaderHtml} from './sanitize';
import {ReaderError} from './types';

// Search never attaches chapter DOM or resolves resources. Strip resource-bearing
// attributes in the XML tree before the HTML sanitizer sees the document.
export async function navigationDocument(source:string):Promise<Document>{
 if(/<!ENTITY|<!DOCTYPE[^>]*(?:\[|SYSTEM|PUBLIC)/i.test(source))throw new ReaderError('INVALID_EPUB');
 const xml=new DOMParser().parseFromString(source,'application/xhtml+xml');
 if(xml.querySelector('parsererror')||xml.documentElement.localName!=='html')throw new ReaderError('INVALID_EPUB');
 for(const element of xml.querySelectorAll('*')){
  for(const attribute of [...element.attributes])if(/^(?:src|srcset|href|xlink:href|poster|background|style)$/i.test(attribute.name))element.removeAttribute(attribute.name);
  if(element.localName==='style')element.textContent='';
 }
 const html=await sanitizeReaderHtml(new XMLSerializer().serializeToString(xml),'chapter.xhtml',{url:async()=>'',dispose(){}});
 return new DOMParser().parseFromString(html,'text/html');
}

export function chapterText(doc:Document){
 const nodes:Text[]=[],walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);let node:Node|null,text='';
 while((node=walker.nextNode())){
  const parent=node.parentElement;if(parent?.closest('script,style,[hidden],[aria-hidden="true"]'))continue;
  nodes.push(node as Text);text+=node.textContent||'';
 }
 return {nodes,text};
}

export function textRange(doc:Document,nodes:Text[],start:number,length=0){
 const range=doc.createRange();let offset=0,started=false;
 for(const node of nodes){
  const end=offset+node.length;
  if(!started&&start<end){range.setStart(node,Math.max(0,start-offset));range.collapse(true);started=true;}
  if(started&&start+length<=end){range.setEnd(node,Math.max(0,start+length-offset));return range;}
  offset=end;
 }
 if(!started){range.selectNodeContents(doc.body);range.collapse(false);}return range;
}

export function textOffset(nodes:Text[],range:Range){
 let offset=0;for(const node of nodes){if(node===range.startContainer)return offset+range.startOffset;offset+=node.length;}return 0;
}
