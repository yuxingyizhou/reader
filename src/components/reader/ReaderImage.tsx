'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
export default function ReaderImage({image,onClose}:{image:{src:string;alt:string};onClose:()=>void}){
 const [zoom,setZoom]=useState(1),[source,setSource]=useState(''),[failed,setFailed]=useState(false);const button=useRef<HTMLButtonElement>(null);
 useEffect(()=>{let live=true,url='';const controller=new AbortController();const previous=document.activeElement;button.current?.focus();
  // Own a copy so chapter eviction cannot revoke an image while it is open.
  if(image.src.startsWith('blob:'))void fetch(image.src,{signal:controller.signal}).then(response=>response.blob()).then(blob=>{if(live){url=URL.createObjectURL(blob);setSource(url);}}).catch(()=>{if(live)setFailed(true);});
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.stopPropagation();onClose();}if(event.key==='Tab'){const items=[...document.querySelectorAll<HTMLButtonElement>('.reader-image-dialog button')];const index=items.indexOf(document.activeElement as HTMLButtonElement);if(event.shiftKey&&index<=0){event.preventDefault();items.at(-1)?.focus();}else if(!event.shiftKey&&index===items.length-1){event.preventDefault();items[0]?.focus();}}};
  document.addEventListener('keydown',key,true);return()=>{live=false;controller.abort();if(url)URL.revokeObjectURL(url);document.removeEventListener('keydown',key,true);if(previous instanceof HTMLElement)previous.focus({preventScroll:true});};
 },[image.src,onClose]);
 return createPortal(<div className="modal-shade reader-image-shade" onClick={event=>{if(event.target===event.currentTarget)onClose();}}><section className="reader-image-dialog" role="dialog" aria-modal="true" aria-label="书中插图"><header><span>{image.alt||'书中插图'}</span><div><button type="button" aria-label="缩小插图" disabled={zoom<=.5} onClick={()=>setZoom(value=>Math.max(.5,value-.25))}>−</button><button type="button" onClick={()=>setZoom(1)} aria-label="重置插图缩放">{Math.round(zoom*100)}%</button><button type="button" aria-label="放大插图" disabled={zoom>=4} onClick={()=>setZoom(value=>Math.min(4,value+.25))}>＋</button><button ref={button} type="button" onClick={onClose} aria-label="关闭插图">关闭</button></div></header><div className="reader-image-viewport">{source?<img src={source} alt={image.alt} style={{width:`${zoom*100}%`,maxWidth:'none'}}/>:<p role="status">{failed?'插图暂时无法展开，请关闭后重试。':'正在展开插图…'}</p>}</div></section></div>,document.body);
}
