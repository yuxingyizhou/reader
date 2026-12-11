'use client';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {PDFDocumentProxy,PDFDocumentLoadingTask,PDFPageProxy} from 'pdfjs-dist';
import type {SeriesAsset} from '@/lib/series/types';
import {ApiError} from '@/lib/auth-client';
import {seriesError} from '@/lib/series/api';
import {seriesProgressWriter} from '@/lib/series/progress';
import SeriesPdfSurface,{pdfReadingPosition,scrollPdfTo} from './SeriesPdfSurface';
import styles from './series.module.css';

async function readRange(url:string,start:number,end:number,signal:AbortSignal){
 const response=await fetch(url,{signal,credentials:'same-origin',cache:'no-store',headers:{Range:'bytes='+start+'-'+(end-1)}});
 if(response.status!==206){
  const problem=await response.json().catch(()=>null) as {error?:{code?:string}}|null;
  throw new ApiError(problem?.error?.code||'SERIES_RANGE_UNAVAILABLE');
 }
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length!==end-start)throw new ApiError('SERIES_RANGE_UNAVAILABLE');
 return bytes;
}

export default function SeriesPdf({chapter,asset,reload}:{chapter:string;asset:SeriesAsset;reload:()=>void}){
 const container=useRef<HTMLDivElement>(null),surface=useRef<HTMLDivElement>(null),toolbar=useRef<HTMLElement>(null);
 const writer=useRef<ReturnType<typeof seriesProgressWriter>|null>(null),zoomAnchor=useRef<number|null>(null);
 const [document,setDocument]=useState<PDFDocumentProxy|null>(null),[error,setError]=useState(''),[syncError,setSyncError]=useState('');
 const [loadedPage,setLoadedPage]=useState<{document:PDFDocumentProxy;page:PDFPageProxy}|null>(null);
 const [page,setPage]=useState(Math.max(1,asset.progress.position)),[jump,setJump]=useState(String(Math.max(1,asset.progress.position)));
 const [complete,setComplete]=useState(asset.progress.complete),[zoom,setZoom]=useState(1),[width,setWidth]=useState(0),[position,setPosition]=useState(0);
 const [attempt,retry]=useState(0);
 const pdfPage=loadedPage?.document===document&&loadedPage?.page.pageNumber===page?loadedPage.page:null;
 const viewport=useMemo(()=>{
  if(!pdfPage||!width)return null;
  const original=pdfPage.getViewport({scale:1});
  return pdfPage.getViewport({scale:Math.max(.001,(width-16)/original.width*zoom)});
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
  const sink=seriesProgressWriter(chapter,'pdf',asset.progress,error=>setSyncError(seriesError(error,'PDF 进度保存失败。')));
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
  if(anchor!==null&&viewport&&surface.current&&toolbar.current){
   scrollPdfTo(surface.current,toolbar.current,anchor);
   zoomAnchor.current=null;
  }
 },[viewport]);

 useEffect(()=>setJump(String(page)),[page]);

 function go(next:number){
  if(!document||!Number.isSafeInteger(next)||next<1||next>document.numPages){setJump(String(page));return;}
  if(next!==page&&surface.current&&toolbar.current&&pdfReadingPosition(surface.current,toolbar.current).offset>0)
   scrollPdfTo(surface.current,toolbar.current,0);
  setError('');setPosition(0);
  setPage(next);setJump(String(next));writer.current?.update(next,complete,true);
 }
 function changeZoom(next:number){
  if(next!==zoom&&surface.current&&toolbar.current){
   const {offset,length}=pdfReadingPosition(surface.current,toolbar.current);
   if(offset>0&&length)zoomAnchor.current=Math.min(1,offset/length);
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
   <label>缩放 <select value={zoom} onChange={event=>changeZoom(Number(event.currentTarget.value))}>
    <option value={.75}>75%</option><option value={1}>适应宽度</option><option value={1.25}>125%</option><option value={1.5}>150%</option>
   </select></label>
   <button type="button" disabled={!document} aria-pressed={complete} onClick={mark}>{complete?'已读完':'标为读完'}</button>
   {longPage&&!error&&<label className={styles.pdfPosition}>
    <span>本页 {position}%</span>
    <input type="range" min={0} max={100} step={1} value={position} aria-label="本页阅读位置"
     aria-valuetext={position+'%'} onChange={event=>{
      if(surface.current&&toolbar.current)scrollPdfTo(surface.current,toolbar.current,Number(event.currentTarget.value)/100);
     }}/>
   </label>}
  </header>
  {syncError&&<p role="alert">{syncError} <button onClick={reload}>重新载入进度</button></p>}
  {error&&<p role="alert">{error} <button onClick={()=>retry(value=>value+1)}>重试</button></p>}
  {!document&&!error&&<p role="status">正在打开 PDF…</p>}
  <div ref={container} className={styles.pdfView} aria-busy={!!document&&!pdfPage&&!error}>
   {pdfPage&&viewport&&!error&&<SeriesPdfSurface key={page+':'+attempt} page={pdfPage} viewport={viewport} toolbar={toolbar} surface={surface}
    longPage={longPage} onPosition={setPosition} onError={renderError}/>}
  </div>
 </section>;
}
