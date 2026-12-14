'use client';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import type {PDFDocumentProxy,PDFDocumentLoadingTask,PDFPageProxy} from 'pdfjs-dist';
import type {SeriesAsset} from '@/lib/series/types';
import {ApiError} from '@/lib/auth-client';
import {seriesError} from '@/lib/series/api';
import {seriesProgressWriter} from '@/lib/series/progress';
import OverflowMenu from '@/components/shared/OverflowMenu';
import SeriesPdfSurface,{pdfReadingPosition,scrollPdfTo} from './SeriesPdfSurface';
import {scanHint} from './scan';
import styles from './series.module.css';

async function readRange(url:string,start:number,end:number,signal:AbortSignal){
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  try{return await fetchRange(url,start,end,AbortSignal.any([signal,AbortSignal.timeout(45000)]));}
  catch(error){
   if(signal.aborted||attempt>=1||(error instanceof ApiError&&!error.retryable))throw error;
   await new Promise(resolve=>setTimeout(resolve,600));
  }
 }
}

async function fetchRange(url:string,start:number,end:number,signal:AbortSignal){
 const response=await fetch(url,{signal,credentials:'same-origin',cache:'no-store',headers:{Range:'bytes='+start+'-'+(end-1)}});
 if(response.status===204){
  // Download managers can intercept a merged PDF.js range. Keep each fallback
  // request within the server's 64 KiB envelope limit.
  const result=new Uint8Array(end-start);
  for(let offset=start;offset<end;offset+=65536){
   result.set(await envelope(url,offset,Math.min(end,offset+65536),signal),offset-start);
  }
  return result;
 }
 async function envelope(url:string,start:number,end:number,signal:AbortSignal){
  const retry=await fetch(url,{signal,credentials:'same-origin',cache:'no-store',
   headers:{Range:'bytes='+start+'-'+(end-1),Accept:'application/vnd.reader.chunk+json'}});
  if(retry.status!==200||!retry.headers.get('content-type')?.startsWith('application/json'))
   throw new ApiError('SERIES_RANGE_UNAVAILABLE',retry.status>=500);
  const {data}=await retry.json() as {data?:unknown};
  if(typeof data!=='string'||data.length!==4*Math.ceil((end-start)/3))throw new ApiError('SERIES_RANGE_UNAVAILABLE');
  const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0));
  if(bytes.length!==end-start)throw new ApiError('SERIES_RANGE_UNAVAILABLE');
  return bytes;
 }
 if(response.status!==206){
  const problem=await response.json().catch(()=>null) as {error?:{code?:string}}|null;
  throw new ApiError(problem?.error?.code||'SERIES_RANGE_UNAVAILABLE',response.status>=500&&!problem?.error?.code);
 }
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length!==end-start)throw new ApiError('SERIES_RANGE_UNAVAILABLE');
 return bytes;
}

type Zoom='reading'|'fit'|'0.75'|'1.25'|'1.5';
const readingWidth=740;

export default function SeriesPdf({chapter,asset,owner,scrollport,reload}:{
 chapter:string;asset:SeriesAsset;owner:string;scrollport:RefObject<HTMLDivElement|null>;reload:()=>void;
}){
 const container=useRef<HTMLDivElement>(null),surface=useRef<HTMLDivElement>(null),toolbar=useRef<HTMLElement>(null);
 const writer=useRef<ReturnType<typeof seriesProgressWriter>|null>(null),zoomAnchor=useRef<number|null>(null);
 const [document,setDocument]=useState<PDFDocumentProxy|null>(null),[error,setError]=useState(''),[syncError,setSyncError]=useState('');
 const [loadedPage,setLoadedPage]=useState<{document:PDFDocumentProxy;page:PDFPageProxy}|null>(null);
 const [page,setPage]=useState(Math.max(1,asset.progress.position)),[jump,setJump]=useState(String(Math.max(1,asset.progress.position)));
 const [complete,setComplete]=useState(asset.progress.complete),[zoom,setZoom]=useState<Zoom>('reading'),[width,setWidth]=useState(0),[position,setPosition]=useState(0);
 const [attempt,retry]=useState(0);
 const pdfPage=loadedPage?.document===document&&loadedPage?.page.pageNumber===page?loadedPage.page:null;
 const viewport=useMemo(()=>{
  if(!pdfPage||!width)return null;
  const original=pdfPage.getViewport({scale:1});
  const available=Math.max(1,width-16);
  const preferred=zoom==='fit'?available:Math.min(available,readingWidth);
  const multiplier=zoom==='reading'||zoom==='fit'?1:Number(zoom);
  return pdfPage.getViewport({scale:preferred*multiplier/original.width});
 },[pdfPage,width,zoom]);
 const longPage=!!viewport&&viewport.height/viewport.width>2.5;
 const renderError=useCallback((cause:unknown)=>setError(seriesError(cause,'本页无法渲染。')),[]);

 useEffect(()=>{
  const element=container.current;
  if(!element)return;
  const observer=new ResizeObserver(()=>setWidth(element.clientWidth));
  observer.observe(element);
  return()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  const sink=seriesProgressWriter(chapter,'pdf',asset.progress,error=>{if(writer.current===sink)setSyncError(seriesError(error,'PDF 进度保存失败。'));},()=>{if(writer.current===sink)setSyncError('');});
  writer.current=sink;
  return()=>sink.flush();
 },[chapter,asset.progress]);
 useEffect(()=>{
  const controller=new AbortController();
  let task:PDFDocumentLoadingTask|undefined;
  setDocument(null);setError('');
  function failed(cause:unknown){
   if(controller.signal.aborted)return;
   setError(seriesError(cause,'PDF 无法打开，请检查文件后重试。'));
   controller.abort();
   void task?.destroy().catch(()=>{});
  }
  void (async()=>{
   const [pdf,initial]=await Promise.all([
    import('pdfjs-dist'),readRange(asset.url,0,Math.min(asset.bytes,65536),controller.signal)
   ]);
   if(controller.signal.aborted)return;
   const base='/vendor/pdfjs/'+pdf.version+'/';
   pdf.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
   pdf.GlobalWorkerOptions.rendererSrc=base+'pdf.renderer.min.mjs';
   class Transport extends pdf.PDFDataRangeTransport{
    override requestDataRange(start:number,end:number){
     void readRange(asset.url,start,end,controller.signal).then(bytes=>{
      if(!controller.signal.aborted)this.onDataRange(start,bytes);
     }).catch(failed);
    }
    override abort(){controller.abort();}
   }
   // 使用站内 Range 接口按需读取 PDF，避免首屏把整个网盘文件下载到内存。
   task=pdf.getDocument({range:new Transport(asset.bytes,initial,asset.bytes<=initial.length),disableStream:true,disableAutoFetch:true,
    // Native JPEG decoding and offscreen conversion can each shrink tall scans.
    ...(scanHint(initial)?{isOffscreenCanvasSupported:false,isImageDecoderSupported:false,maxImageSize:32000000}:{}),
    cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/'});
   const loaded=await task.promise;
   if(controller.signal.aborted)return;
   setDocument(loaded);
   setPage(value=>Math.min(value,loaded.numPages));
  })().catch(failed);
  return()=>{controller.abort();void task?.destroy().catch(()=>{});};
 },[asset.url,asset.bytes,attempt]);
 useEffect(()=>{
  if(!document)return;
  let cancelled=false;
  void document.getPage(page).then(pdfPage=>{
   if(!cancelled)setLoadedPage({document,page:pdfPage});
  }).catch(cause=>{if(!cancelled)renderError(cause);});
  return()=>{cancelled=true;};
 },[document,page,renderError]);
 useLayoutEffect(()=>{
  const anchor=zoomAnchor.current;
  const element=surface.current,bar=toolbar.current,port=scrollport.current;
  if(anchor!==null&&viewport&&element&&bar&&port){
   const {length}=pdfReadingPosition(element,bar,port);
   scrollPdfTo(element,bar,port,Math.min(length,element.getBoundingClientRect().height*anchor));
   zoomAnchor.current=null;
  }
 },[viewport,scrollport]);

 useEffect(()=>setJump(String(page)),[page]);

 function go(next:number){
  if(!document||!Number.isSafeInteger(next)||next<1||next>document.numPages){setJump(String(page));return;}
  const element=surface.current,bar=toolbar.current,port=scrollport.current;
  if(next!==page&&element&&bar&&port&&pdfReadingPosition(element,bar,port).offset>0)scrollPdfTo(element,bar,port,0);
  setError('');setPosition(0);
  setPage(next);setJump(String(next));writer.current?.update(next,complete,true);
 }
 function changeZoom(next:Zoom){
  const element=surface.current,bar=toolbar.current,port=scrollport.current;
  if(next!==zoom&&element&&bar&&port){
   const {offset}=pdfReadingPosition(element,bar,port);
   if(offset>0)zoomAnchor.current=Math.min(1,offset/element.getBoundingClientRect().height);
  }
  setZoom(next);
 }
 function mark(){
  setComplete(!complete);
  writer.current?.update(page,!complete,true);
 }
 return <section className={styles.pdf}>
  <header ref={toolbar} className={styles.pdfToolbar} aria-label="PDF 阅读操作">
   {document&&document.numPages>1&&<>
   <button type="button" disabled={!document||page<=1} onClick={()=>go(page-1)}>上一页</button>
   <form onSubmit={event=>{event.preventDefault();go(Number(jump));}}>
    <label>页码 <input aria-label="PDF 页码" type="number" inputMode="numeric" min={1} max={document?.numPages} disabled={!document}
     value={jump} onChange={event=>setJump(event.currentTarget.value)}/></label>
    <span> / {document?.numPages??'–'}</span>
    <button type="submit" disabled={!document}>跳转</button>
   </form>
   <button type="button" disabled={!document||page>=document.numPages} onClick={()=>go(page+1)}>下一页</button>
   </>}
   <label>缩放 <select value={zoom} onChange={event=>changeZoom(event.currentTarget.value as Zoom)}>
    <option value="reading">阅读宽度</option><option value="fit">适应宽度</option>
    <option value="0.75">75%</option><option value="1.25">125%</option><option value="1.5">150%</option>
   </select></label>
   {longPage&&!error&&<label className={styles.pdfPosition}>
    <span>本页 {position}%</span>
    <input type="range" min={0} max={100} step={1} value={position} aria-label="本页阅读位置"
     aria-valuetext={position+'%'} onChange={event=>{
      const element=surface.current,bar=toolbar.current,port=scrollport.current;
      if(element&&bar&&port){
       const next=Number(event.currentTarget.value),{length}=pdfReadingPosition(element,bar,port);
       setPosition(next);scrollPdfTo(element,bar,port,next/100*length);
      }
     }}/>
   </label>}
   {document&&<div className={styles.pdfMenu}><OverflowMenu label="PDF 更多操作"
    items={[{label:complete?'取消读完标记':'标为读完',selected:complete,action:mark}]}/></div>}
  </header>
  {syncError&&<p role="alert">{syncError} <button onClick={reload}>重新载入进度</button></p>}
  {error&&<p role="alert">{error} <button onClick={()=>retry(value=>value+1)}>重试</button></p>}
  {!document&&!error&&<p role="status">正在打开 PDF…</p>}
  <div ref={container} className={styles.pdfView} aria-busy={!!document&&!pdfPage&&!error}>
   {pdfPage&&viewport&&!error&&<SeriesPdfSurface key={page+':'+attempt} page={pdfPage} viewport={viewport} toolbar={toolbar} surface={surface} scrollport={scrollport}
    longPage={longPage} positionKey={longPage?['reader-series-pdf',owner,chapter,asset.bytes,page].join(':'):undefined}
    onPosition={setPosition} onError={renderError}/>}
  </div>
 </section>;
}
