'use client';
import {useEffect,useRef,useState,type RefObject} from 'react';
import type {PDFPageProxy} from 'pdfjs-dist';
import styles from './series.module.css';

type Viewport=ReturnType<PDFPageProxy['getViewport']>;
const stripHeight=640;
const prefetchMargin=120;

export function pdfReadingPosition(page:HTMLElement,toolbar:HTMLElement){
 const bounds=page.getBoundingClientRect();
 const top=Math.max(0,toolbar.getBoundingClientRect().bottom);
 const bottomInset=window.matchMedia('(max-width:720px)').matches?144:96;
 const visibleHeight=Math.max(1,window.innerHeight-toolbar.offsetHeight-bottomInset);
 return {offset:Math.max(0,top-bounds.top),length:Math.max(0,bounds.height-visibleHeight)};
}

export function scrollPdfTo(page:HTMLElement,toolbar:HTMLElement,fraction:number){
 const bounds=page.getBoundingClientRect();
 const {length}=pdfReadingPosition(page,toolbar);
 window.scrollBy({top:bounds.top-toolbar.offsetHeight+length*fraction,behavior:'instant'});
}

function PdfStrip({page,viewport,resolution,top,height,width,onError}:{
 page:PDFPageProxy;viewport:Viewport;resolution:number;top:number;height:number;width:number;onError:(cause:unknown)=>void;
}){
 const canvas=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  if(!canvas.current)return;
  let cancelled=false;
  // The backing canvas clips the result to this strip. The integer offset keeps adjacent strips aligned.
  const task=page.render({canvas:canvas.current,viewport,transform:[resolution,0,0,resolution,0,-top]});
  void task.promise.catch(cause=>{if(!cancelled)onError(cause);});
  return()=>{cancelled=true;task.cancel();};
 },[page,viewport,resolution,top,height,width,onError]);
 return <canvas ref={canvas} aria-hidden="true" width={width} height={height}
  style={{top:top/resolution,width:width/resolution,height:height/resolution}}/>;
}

export default function SeriesPdfSurface({page,viewport,toolbar,surface,longPage,onPosition,onError}:{
 page:PDFPageProxy;viewport:Viewport;toolbar:RefObject<HTMLElement|null>;surface:RefObject<HTMLDivElement|null>;
 longPage:boolean;onPosition:(value:number)=>void;onError:(cause:unknown)=>void;
}){
 const [visible,setVisible]=useState({start:0,end:1,first:0});
 const [density,setDensity]=useState(()=>window.devicePixelRatio||1);
 const resolution=Math.min(density,3,4096/viewport.width);
 const width=Math.ceil(viewport.width*resolution),height=Math.ceil(viewport.height*resolution);
 const step=Math.max(1,Math.floor(stripHeight*resolution)),count=Math.ceil(height/step);

 useEffect(()=>{
  let frame=0;
  const sample=()=>{
   frame=0;
   const element=surface.current,bar=toolbar.current;
   if(!element||!bar)return;
   const bounds=element.getBoundingClientRect();
   const {offset,length}=pdfReadingPosition(element,bar);
   const visibleBottom=Math.max(Math.min(stripHeight,bounds.height),window.innerHeight-bounds.top);
   const first=Math.min(count-1,Math.floor(offset*resolution/step));
   const start=Math.min(first,Math.floor(Math.max(0,offset-prefetchMargin)*resolution/step));
   const end=Math.min(count,Math.max(first+1,Math.ceil((visibleBottom+prefetchMargin)*resolution/step)));
   setVisible(previous=>previous.start===start&&previous.end===end&&previous.first===first?previous:{start,end,first});
   if(longPage)onPosition(length?Math.min(100,Math.round(offset/length*100)):0);
  };
  const scroll=()=>{if(!frame)frame=requestAnimationFrame(sample);};
  const resize=()=>{setDensity(window.devicePixelRatio||1);scroll();};
  sample();
  window.addEventListener('scroll',scroll,{passive:true});
  window.addEventListener('resize',resize);
  return()=>{
   window.removeEventListener('scroll',scroll);
   window.removeEventListener('resize',resize);
   cancelAnimationFrame(frame);
  };
 },[count,resolution,step,toolbar,surface,onPosition,longPage]);

 const start=Math.min(count-1,visible.start),end=Math.min(count,visible.end);
 // Put strips in view first, then render the small margin outside the viewport.
 const indices=Array.from({length:end-start},(_,index)=>index+start)
  .sort((left,right)=>Math.abs(left-visible.first)-Math.abs(right-visible.first)||left-right);
 return <div ref={surface} className={styles.pdfPage} role="img" aria-label={'PDF 第 '+page.pageNumber+' 页'}
  style={{width:width/resolution,height:height/resolution}}>
  {indices.map(index=><PdfStrip key={index} page={page} viewport={viewport} resolution={resolution} top={index*step}
   width={width} height={Math.min(step,height-index*step)} onError={onError}/>)}
 </div>;
}
