'use client';
import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy,PDFDocumentLoadingTask,RenderTask} from 'pdfjs-dist';
import type {SeriesAsset} from '@/lib/series/types';
import {ApiError} from '@/lib/auth-client';
import {seriesError} from '@/lib/series/api';
import {seriesProgressWriter} from '@/lib/series/progress';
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
 const container=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),writer=useRef<ReturnType<typeof seriesProgressWriter>|null>(null);
 const [document,setDocument]=useState<PDFDocumentProxy|null>(null),[error,setError]=useState(''),[syncError,setSyncError]=useState('');
 const [page,setPage]=useState(Math.max(1,asset.progress.position)),[jump,setJump]=useState(String(Math.max(1,asset.progress.position)));
 const [complete,setComplete]=useState(asset.progress.complete),[zoom,setZoom]=useState(1),[width,setWidth]=useState(0),[rendering,setRendering]=useState(false);
 const [attempt,retry]=useState(0);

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
   const pdf=await import('pdfjs-dist');
   const base='/vendor/pdfjs/'+pdf.version+'/';
   pdf.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
   pdf.GlobalWorkerOptions.rendererSrc=base+'pdf.renderer.min.mjs';
   const initial=await readRange(asset.url,0,Math.min(asset.bytes,65536),controller.signal);
   if(controller.signal.aborted)return;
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
  if(!document||!width||!canvas.current)return;
  const target=canvas.current;
  let task:RenderTask|undefined,cancelled=false;
  setRendering(true);
  void document.getPage(page).then(pdfPage=>{
   if(cancelled)return;
   const original=pdfPage.getViewport({scale:1});
   const scale=Math.min(1.7,(width-16)/original.width)*zoom;
   const viewport=pdfPage.getViewport({scale:Math.max(.1,scale)});
   const resolution=Math.min(window.devicePixelRatio||1,2);
   target.width=Math.floor(viewport.width*resolution);target.height=Math.floor(viewport.height*resolution);
   target.style.width=viewport.width+'px';target.style.height=viewport.height+'px';
   task=pdfPage.render({canvas:target,viewport,transform:[resolution,0,0,resolution,0,0]});
   return task.promise;
  }).catch(cause=>{if(!cancelled)setError(seriesError(cause,'本页无法渲染。'));}).finally(()=>{if(!cancelled)setRendering(false);});
  return()=>{cancelled=true;task?.cancel();};
 },[document,page,width,zoom]);

 useEffect(()=>setJump(String(page)),[page]);

 function go(next:number){
  if(!document||!Number.isSafeInteger(next)||next<1||next>document.numPages){setJump(String(page));return;}
  setPage(next);setJump(String(next));writer.current?.update(next,complete,true);
 }
 function mark(){
  setComplete(!complete);
  writer.current?.update(page,!complete,true);
 }
 return <section className={styles.pdf}>
  <header className={styles.pdfToolbar} aria-label="PDF 阅读操作">
   <button type="button" disabled={!document||page<=1} onClick={()=>go(page-1)}>上一页</button>
   <form onSubmit={event=>{event.preventDefault();go(Number(jump));}}>
    <label>页码 <input aria-label="PDF 页码" type="number" inputMode="numeric" min={1} max={document?.numPages} disabled={!document}
     value={jump} onChange={event=>setJump(event.currentTarget.value)}/></label>
    <span> / {document?.numPages??'–'}</span>
    <button type="submit" disabled={!document}>跳转</button>
   </form>
   <button type="button" disabled={!document||page>=document.numPages} onClick={()=>go(page+1)}>下一页</button>
   <label>缩放 <select value={zoom} onChange={event=>setZoom(Number(event.currentTarget.value))}>
    <option value={.75}>75%</option><option value={1}>适应宽度</option><option value={1.25}>125%</option><option value={1.5}>150%</option>
   </select></label>
   <button type="button" disabled={!document} aria-pressed={complete} onClick={mark}>{complete?'已读完':'标为读完'}</button>
  </header>
  {syncError&&<p role="alert">{syncError} <button onClick={reload}>重新载入进度</button></p>}
  {error&&<p role="alert">{error} <button onClick={()=>retry(value=>value+1)}>重试</button></p>}
  {!document&&!error&&<p role="status">正在打开 PDF…</p>}
  <div ref={container} className={styles.pdfView} aria-busy={rendering}>
   <canvas ref={canvas} role="img" aria-label={'PDF 第 '+page+' 页'} hidden={!document||!!error}/>
  </div>
 </section>;
}
