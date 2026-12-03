'use client';
import {useEffect,useRef} from 'react';
import {openReaderArchive} from '@/lib/reader/archive';
import {createEpubEngine,type EpubEngine} from '@/lib/reader/epub-engine';
import type {ReaderPosition,ReaderSettings,ReaderPositionMeta,ReaderDocumentContext} from '@/lib/reader/types';
import type {ReaderInteraction} from '@/lib/reader/interaction';
type Props={file:Blob;settings:ReaderSettings;initialCfi?:string;interaction?:ReaderInteraction;registerDocument:(doc:Document,context?:ReaderDocumentContext)=>()=>void;onPosition:(position:ReaderPosition,meta?:ReaderPositionMeta)=>void;onReady:(engine:EpubEngine|null)=>void;onError:(error:unknown)=>void;onTurn?:()=>void;canInteract?:()=>boolean};
export default function PaperBook(props:Props){
 const host=useRef<HTMLDivElement>(null),current=useRef(props),engine=useRef<EpubEngine|null>(null);current.current=props;
 useEffect(()=>{const controller=new AbortController();let resize:ReturnType<typeof setTimeout>|null=null;const target=host.current!;
  const section=target.closest<HTMLElement>('.room-book-reader');
  const toolbar=section?.querySelector('.reader-toolbar');
  const phoneFooter=section?.querySelector('.reader-tablet-footer');
  const availableHeight=()=>{
   if(section?.dataset.mobile==='true'){
    const height=Math.max(180,Math.floor(window.innerHeight-(toolbar?.getBoundingClientRect().height??0)-(phoneFooter?.getBoundingClientRect().height??0)));
    target.style.setProperty('--reader-height',String(height));
    return height;
   }
   const focused=target.closest('[data-reader-focus="true"]');if(focused){const toolbar=focused.querySelector('.reader-toolbar'),footer=[...focused.querySelectorAll('.reader-footer-controls,.reader-tablet-footer')].find(node=>node.getBoundingClientRect().height>0);const height=Math.max(360,window.innerHeight-(toolbar?.getBoundingClientRect().bottom||70)-(footer?.getBoundingClientRect().height||80)-24);target.style.setProperty('--reader-height',String(height));return height;}target.style.removeProperty('--reader-height');return window.innerHeight-150;};availableHeight();
  let restored=false,latest:ReaderPosition|null=null;
  void (async()=>{const archive=await openReaderArchive(props.file,controller.signal);try{const prepared=current.current.settings;const instance=await createEpubEngine({host:target,archive,settings:prepared,signal:controller.signal,interaction:current.current.interaction,onPosition:(p,meta)=>{latest=p;if(restored)current.current.onPosition(p,meta);},canInteract:()=>current.current.canInteract?.()!==false,onError:e=>current.current.onError(e),onTurn:()=>current.current.onTurn?.(),onDocument:(doc,context)=>current.current.registerDocument(doc,context)});if(controller.signal.aborted){instance.dispose();return;}engine.current=instance;if(prepared!==current.current.settings)await instance.configure(current.current.settings);if(props.initialCfi)await instance.go(props.initialCfi,{remember:false,cause:'restore'});if(controller.signal.aborted)return;restored=true;if(latest)current.current.onPosition(latest,{cause:'restore'});current.current.onReady(instance);}catch(e){archive.dispose();throw e;}})().catch(e=>{if(!controller.signal.aborted)current.current.onError(e);});
  let previousWidth=target.clientWidth,previousHeight=availableHeight();const reflow=()=>{if(!target.clientWidth)return;const height=availableHeight();if(target.clientWidth===previousWidth&&height===previousHeight)return;previousWidth=target.clientWidth;previousHeight=height;if(resize)clearTimeout(resize);resize=setTimeout(()=>{if(engine.current)void engine.current.configure(current.current.settings).catch(e=>{if(!controller.signal.aborted)current.current.onError(e);});},180);};const observer=new ResizeObserver(reflow);observer.observe(target);
  if(toolbar)observer.observe(toolbar);
  if(phoneFooter)observer.observe(phoneFooter);
  window.addEventListener('resize',reflow);
  const focusObserver=new MutationObserver(reflow);
  if(section)focusObserver.observe(section,{attributes:true,attributeFilter:['data-reader-focus','data-mobile']});
  return()=>{observer.disconnect();focusObserver.disconnect();window.removeEventListener('resize',reflow);if(resize)clearTimeout(resize);controller.abort();engine.current?.dispose();engine.current=null;current.current.onReady(null);};
 },[props.file]);
 useEffect(()=>{if(engine.current)void engine.current.configure(props.settings).catch(e=>current.current.onError(e));},[props.settings]);
 return <div className={`paper-book-shell ${props.settings.theme==='night'?'paper-night':''}`}><div className="paper-book-host" ref={host}/></div>;
}
