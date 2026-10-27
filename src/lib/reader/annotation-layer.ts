import type {ReaderDocumentContext} from './types';
import type {AnnotationValue,ReaderRecord} from './state-types';
import {resolveReaderAnchor} from './annotation-anchor';
type Piece={id:string;x:number;y:number;width:number;height:number;weight:number};
type Box={left:number;right:number;top:number;bottom:number};
type Geometry={anchors:Map<string,Box[]>;refresh:Set<()=>void>};
// Frames of one measured chapter share layout. Cache unshifted coordinates,
// never Ranges or documents. Reflow creates a new, weakly held chapter key.
const layouts=new WeakMap<object,Geometry>();
function chapterGeometry(key:object){let cache=layouts.get(key);if(!cache){cache={anchors:new Map(),refresh:new Set()};layouts.set(key,cache);}return cache;}
export function createAnnotationLayer(context:ReaderDocumentContext){
 const {doc,pageElement,frame,pageWidth,pageHeight}=context,cache=chapterGeometry(context.layoutKey||doc),layer=document.createElement('div');
 layer.className='reader-annotation-layer';layer.setAttribute('aria-hidden','true');layer.style.cssText=`position:absolute;left:0;top:0;width:${pageWidth}px;height:${pageHeight}px;pointer-events:none;overflow:hidden;z-index:2;contain:strict`;
 pageElement.appendChild(layer);let disposed=false,scheduled=0,needsLayout=false,stamp='',items:ReaderRecord<AnnotationValue>[]=[],pieces:Piece[]=[];
 function draw(){
  if(disposed)return;needsLayout=false;pieces=[];layer.replaceChildren();const nodes=document.createDocumentFragment(),offsetX=frame.offsetLeft,offsetY=frame.offsetTop,shift=context.pageIndex*pageWidth;
  for(const item of items){const mark=item.value;if(item.deleted||!mark||mark.sectionHref!==context.sectionHref)continue;
   const key=JSON.stringify([mark.cfi,mark.quote,mark.prefix,mark.suffix]);let rects=cache.anchors.get(key);
   if(!rects){const range=resolveReaderAnchor(context,mark);rects=range?[...range.getClientRects()].map(r=>({left:r.left+shift,right:r.right+shift,top:r.top,bottom:r.bottom})):[];if(cache.anchors.size>=1000)cache.anchors.delete(cache.anchors.keys().next().value!);if(rects.length)cache.anchors.set(key,rects);else if(range)needsLayout=true;}
   const seen=new Set<string>();
   for(const rect of rects){
    const x=Math.max(0,rect.left-shift+offsetX),y=Math.max(0,rect.top+offsetY),right=Math.min(pageWidth,rect.right-shift+offsetX),bottom=Math.min(pageHeight,rect.bottom+offsetY);if(right<=x||bottom<=y)continue;
    const key=[x,y,right,bottom].map(n=>Math.round(n*10)).join(':');if(seen.has(key))continue;seen.add(key);const width=right-x,height=bottom-y;pieces.push({id:item.id,x,y,width,height,weight:mark.quote.length});
    if(mark.mark==='none')continue;const piece=document.createElement('span');piece.dataset.annotationId=item.id;piece.className='reader-annotation-piece';const color={yellow:'rgba(223,177,58,.27)',green:'rgba(112,153,94,.25)',rose:'rgba(197,119,131,.25)'}[mark.color];piece.style.cssText=`position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px;box-sizing:border-box;border-radius:2px;${mark.mark==='underline'?'border-bottom:2px solid '+{yellow:'#bc933c',green:'#759568',rose:'#b87e89'}[mark.color]:'background:'+color}`;nodes.appendChild(piece);
   }
   if(mark.mark==='none'&&mark.note){const last=pieces.filter(p=>p.id===item.id).at(-1);if(last){const dot=document.createElement('span');dot.dataset.annotationId=item.id;dot.className='reader-annotation-comment';dot.textContent='✎';dot.style.cssText=`position:absolute;left:${Math.max(0,Math.min(pageWidth-18,last.x+last.width-18))}px;top:${Math.max(0,Math.min(pageHeight-18,last.y+last.height-18))}px;font-size:12px;color:#748765;background:#fffbea;border-radius:4px;width:18px;height:18px;line-height:18px;text-align:center`;nodes.appendChild(dot);}}
  }layer.appendChild(nodes);
 }
 const refresh=()=>{stamp='';if(!disposed&&!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;draw();});};
 const observer=new ResizeObserver(()=>{if(needsLayout&&frame.offsetWidth&&frame.offsetHeight)refresh();});observer.observe(frame);
 const invalidate=()=>{cache.anchors.clear();for(const notify of cache.refresh)notify();};cache.refresh.add(refresh);
 const images=[...doc.images];for(const image of images)if(!image.complete)image.addEventListener('load',invalidate);if(doc.fonts.status!=='loaded')void doc.fonts.ready.then(()=>{if(!disposed)invalidate();});
 return {
  update(next:ReaderRecord<AnnotationValue>[]){const relevant=next.filter(item=>!item.deleted&&item.value?.sectionHref===context.sectionHref),version=JSON.stringify(relevant.map(item=>[item.id,item.revision,item.updatedAt,item.value?.mark,item.value?.color,item.value?.cfi]));if(version===stamp)return;stamp=version;items=relevant;draw();},
  hitTest(x:number,y:number){return pieces.filter(p=>x+frame.offsetLeft>=p.x&&x+frame.offsetLeft<=p.x+p.width&&y+frame.offsetTop>=p.y&&y+frame.offsetTop<=p.y+p.height).sort((a,b)=>a.weight-b.weight||a.id.localeCompare(b.id))[0]?.id||null;},
  dispose(){if(disposed)return;disposed=true;observer.disconnect();cancelAnimationFrame(scheduled);cache.refresh.delete(refresh);for(const image of images)image.removeEventListener('load',invalidate);items=[];pieces=[];layer.remove();}
 };
}
