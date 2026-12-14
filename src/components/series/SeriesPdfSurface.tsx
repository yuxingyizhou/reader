'use client';
import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import type {PDFPageProxy} from 'pdfjs-dist';
import styles from './series.module.css';
import {drawScan,readScan} from './scan';

const scans=new WeakMap<PDFPageProxy,ReturnType<typeof readScan>>();

type Viewport=ReturnType<PDFPageProxy['getViewport']>;
const stripHeight=640;
const prefetchMargin=120;

export function pdfReadingPosition(page:HTMLElement,toolbar:HTMLElement,scrollport:HTMLElement){
 const bounds=page.getBoundingClientRect();
 const top=scrollport.getBoundingClientRect().top+toolbar.offsetHeight;
 const visibleHeight=Math.max(1,scrollport.clientHeight-toolbar.offsetHeight);
 return {offset:Math.max(0,top-bounds.top),length:Math.max(0,bounds.height-visibleHeight)};
}

export function scrollPdfTo(page:HTMLElement,toolbar:HTMLElement,scrollport:HTMLElement,offset:number){
 const pageTop=page.getBoundingClientRect().top-scrollport.getBoundingClientRect().top;
 scrollport.scrollBy({top:pageTop-toolbar.offsetHeight+offset,behavior:'instant'});
}

function PdfStrip({page,viewport,resolution,top,height,width,onError}:{
 page:PDFPageProxy;viewport:Viewport;resolution:number;top:number;height:number;width:number;onError:(cause:unknown)=>void;
}){
 const canvas=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  if(!canvas.current)return;
  let cancelled=false;
  // The backing canvas clips the result to this strip. The integer offset keeps adjacent strips aligned.
  const target=canvas.current;
  let task:ReturnType<PDFPageProxy['render']>|undefined;
  async function render(){
   if(viewport.height>10*viewport.width){
    const scan=scans.get(page)??readScan(page).catch(()=>null);
    scans.set(page,scan);
    const image=await scan;
    if(cancelled)return;
    if(image&&drawScan(target,image,top,viewport.height*resolution))return;
   }
   task=page.render({canvas:target,viewport,transform:[resolution,0,0,resolution,0,-top]});
   await task.promise;
  }
  void render().catch(cause=>{if(!cancelled)onError(cause);});
  return()=>{cancelled=true;task?.cancel();};
 },[page,viewport,resolution,top,height,width,onError]);
 return <canvas ref={canvas} aria-hidden="true" width={width} height={height}
  style={{top:top/resolution,width:width/resolution,height:height/resolution}}/>;
}

export default function SeriesPdfSurface({page,viewport,toolbar,surface,scrollport,longPage,positionKey,onPosition,onError}:{
 page:PDFPageProxy;viewport:Viewport;toolbar:RefObject<HTMLElement|null>;surface:RefObject<HTMLDivElement|null>;
 scrollport:RefObject<HTMLDivElement|null>;longPage:boolean;positionKey?:string;onPosition:(value:number)=>void;onError:(cause:unknown)=>void;
}){
 const [visible,setVisible]=useState({start:0,end:1,first:0});
 const [density,setDensity]=useState(()=>window.devicePixelRatio||1);
 const resolution=Math.min(density,3,4096/viewport.width);
 const width=Math.ceil(viewport.width*resolution),height=Math.ceil(viewport.height*resolution);
 const step=Math.max(1,Math.floor(stripHeight*resolution)),count=Math.ceil(height/step);

 useLayoutEffect(()=>{
  const element=surface.current,bar=toolbar.current,port=scrollport.current;
  if(!positionKey||!element||!bar||!port)return;
  try{
   const offset=Number(localStorage.getItem(positionKey));
   if(offset>0&&offset<=1){
    const {length}=pdfReadingPosition(element,bar,port);
    scrollPdfTo(element,bar,port,Math.min(length,element.getBoundingClientRect().height*offset));
   }
  }catch{/* Reading remains available with browser storage disabled. */}
 },[positionKey,scrollport,surface,toolbar]);

 useEffect(()=>{
  const element=surface.current,bar=toolbar.current,port=scrollport.current;
  if(!element||!bar||!port)return;
  let frame=0,saveTimer:ReturnType<typeof setTimeout>|undefined;
  const savePosition=()=>{
   if(!positionKey||!element.isConnected)return;
   const bounds=element.getBoundingClientRect(),{offset}=pdfReadingPosition(element,bar,port);
   try{localStorage.setItem(positionKey,String(Math.min(1,offset/bounds.height)));}catch{/* Local storage is optional. */}
  };
  const sample=()=>{
   frame=0;
   const bounds=element.getBoundingClientRect();
   const {offset,length}=pdfReadingPosition(element,bar,port);
   const visibleBottom=Math.max(Math.min(stripHeight,bounds.height),port.getBoundingClientRect().bottom-bounds.top);
   const first=Math.min(count-1,Math.floor(offset*resolution/step));
   const start=Math.min(first,Math.floor(Math.max(0,offset-prefetchMargin)*resolution/step));
   const end=Math.min(count,Math.max(first+1,Math.ceil((visibleBottom+prefetchMargin)*resolution/step)));
   setVisible(previous=>previous.start===start&&previous.end===end&&previous.first===first?previous:{start,end,first});
   if(longPage)onPosition(length?Math.min(100,Math.round(offset/length*100)):0);
  };
  const draw=()=>{if(!frame)frame=requestAnimationFrame(sample);};
  const scroll=()=>{
   draw();
   if(positionKey){clearTimeout(saveTimer);saveTimer=setTimeout(savePosition,180);}
  };
  const resize=()=>{setDensity(window.devicePixelRatio||1);draw();};
  const observer=new ResizeObserver(draw);
  observer.observe(port);observer.observe(bar);
  sample();
  port.addEventListener('scroll',scroll,{passive:true});
  window.addEventListener('resize',resize);
  window.addEventListener('pagehide',savePosition);
  return()=>{
   if(saveTimer!==undefined)savePosition();
   clearTimeout(saveTimer);observer.disconnect();port.removeEventListener('scroll',scroll);
   window.removeEventListener('resize',resize);
   window.removeEventListener('pagehide',savePosition);
   cancelAnimationFrame(frame);
  };
 },[count,resolution,step,toolbar,surface,scrollport,onPosition,longPage,positionKey]);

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
