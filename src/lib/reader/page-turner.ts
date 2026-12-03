import {PageFlip} from 'page-flip/dist/js/page-flip.module.js';
import type {SizeType,FlipCorner} from 'page-flip';
import type {ReaderInteraction} from './interaction';
import {horizontalSwipeDirection} from './page-gesture';

export function createPageTurner(host:HTMLElement,options:{width:number;height:number;single?:boolean;reducedMotion:boolean;pages:HTMLElement[];onCommit:(direction:-1|1,requested:boolean)=>Promise<void>;onTap?:(direction:-1|1)=>void;canTurn?:(direction:-1|1)=>boolean;onError?:(error:unknown)=>void;enabled?:()=>boolean;interaction?:ReaderInteraction}){
 const center=options.single?1:2,visibleWidth=options.width*(options.single?1:2);
 const touch=window.matchMedia('(pointer:coarse)').matches;
 let disposed=false,busy=false,ready=false,committing=false,rebasing=false,resolve:(()=>void)|null=null,reject:((error:unknown)=>void)|null=null,frame=0;
 // Reader handles all pointer input. The library's click filter would also
 // reject programmatic backward turns from the hidden leaf in single-page mode.
 const flip=new PageFlip(host,{width:options.width,height:options.height,size:'fixed' as SizeType,startPage:center,showCover:false,usePortrait:Boolean(options.single),drawShadow:true,maxShadowOpacity:.3,flippingTime:touch?420:650,autoSize:true,mobileScrollSupport:false,disableFlipByClick:false,clickEventForward:false,useMouseEvents:false,showPageCorners:false});
 // Pinned 2.0.7 chooses portrait by the parent's width at load time.
 // Constrain the actual stage, so one-page mode cannot silently become a spread.
 flip.on('flip',event=>{
  const index=Number(event.data);if(!ready||disposed||committing||rebasing||index===center)return;
  const direction=index<center?-1:1;busy=committing=true;
  void options.onCommit(direction,Boolean(resolve)).then(()=>resolve?.(),error=>{reject?.(error);options.onError?.(error);}).finally(()=>{busy=committing=false;resolve=null;reject=null;});
 });
 // page-flip 2.0.7 does not cancel its permanent RAF in destroy(). Capture
 // startup synchronously and drive its pinned renderer only during movement.
 const nativeFrame=window.requestAnimationFrame;
 try{window.requestAnimationFrame=()=>0;flip.loadFromHTML(options.pages);}finally{window.requestAnimationFrame=nativeFrame;}
 host.style.width=visibleWidth+'px';host.style.maxWidth=visibleWidth+'px';flip.update();flip.turnToPage(center);
 // The pinned HTML UI's normal update empties its container, which reloads
 // every iframe. Keep retained pages connected and replace only expired ones.
 const ui=flip.getUI() as unknown as {items:HTMLElement[];getDistElement:()=>HTMLElement;updateItems:(pages:HTMLElement[])=>void;removeHandlers:()=>void;setHandlers:()=>void};
 const stage=(pages:HTMLElement[])=>{const block=ui.getDistElement();let next:HTMLElement|null=null;for(let i=pages.length-1;i>=0;i--){const page=pages[i];if(page.parentElement!==block){page.style.display='none';block.insertBefore(page,next);}next=page;}};
 ui.updateItems=pages=>{ui.removeHandlers();const retained=new Set(pages);for(const old of ui.items)if(!retained.has(old))old.remove();stage(pages);ui.items=pages;ui.setHandlers();};
 type Point={x:number;y:number};
 const renderer=flip.getRender() as unknown as {render:(time:number)=>void};
 const input=flip as unknown as {startUserTouch:(point:Point)=>void;userMove:(point:Point,touch:boolean)=>void;userStop:(point:Point,swipe?:boolean)=>void};
 let lastFrameTime=0,nextTouchFrame=0;
 const tick=(time:number)=>{lastFrameTime=Math.max(lastFrameTime,time);renderer.render(lastFrameTime);};
 // Carry the fixed deadline forward instead of rounding each interval from the
 // last callback; that avoids losing frames to 60/120 Hz timestamp jitter.
 const draw=(time:number)=>{if(disposed)return;if(!touch||time+.75>=nextTouchFrame){tick(time);if(touch)nextTouchFrame+=Math.max(1,Math.floor((time-nextTouchFrame)/(1000/60))+1)*(1000/60);}if(!disposed&&flip.getState()!=='read')frame=nativeFrame(draw);else frame=0;};
 const redraw=()=>{if(!disposed&&!frame)frame=nativeFrame(draw);};
 const point=(e:PointerEvent)=>{const box=host.getBoundingClientRect();return {x:e.clientX-box.left,y:e.clientY-box.top};};
 let dragging:number|null=null,dragEdge=1,dragStart:Point={x:0,y:0},hasMoved=false,capture:Element|null=null,holdTimer:ReturnType<typeof setTimeout>|null=null,deferredTouch=false;
 const enabled=(source:'gesture'|'wheel'='gesture')=>options.enabled?.()!==false&&options.interaction?.canTurn(source)!==false&&!document.querySelector('[aria-modal="true"],dialog[open]');
 const frames=new Set<HTMLIFrameElement>(),bindings=new Set<()=>void>(),swipes=new Map<number,{x:number;y:number;frame:HTMLIFrameElement}>();
 const selected=()=>Boolean(window.getSelection()?.toString()||[...frames].some(frame=>frame.getBoundingClientRect().width&&frame.contentDocument?.getSelection()?.toString()));
 const wheelControl=(target:EventTarget|null)=>Boolean((target as Element)?.closest?.('a,button,input,textarea,select,[contenteditable]'));
 const interactive=(target:EventTarget|null)=>wheelControl(target)||Boolean((target as Element)?.closest?.('img,svg'));
 const trigger=(direction:-1|1,source:'gesture'|'wheel'='gesture')=>{if(!enabled(source)||options.canTurn?.(direction)===false)return;if(options.onTap)options.onTap(direction);else void api.request(direction).catch(error=>options.onError?.(error));};
 const dragPoint=(value:Point)=>options.single&&dragEdge===0?{...value,x:value.x-options.width}:value;
 const begin=(e:PointerEvent,value:Point,element:Element)=>{
  const edge=value.x<visibleWidth/2?0:1;if(!enabled()||busy||disposed||dragging!==null||flip.getState()!=='read'||e.button!==0||(e.pointerType==='touch'&&!e.isPrimary)||e.defaultPrevented||selected()||options.canTurn?.(edge===1?1:-1)===false)return;
  dragging=e.pointerId;dragStart=value;hasMoved=false;dragEdge=edge;capture=element;deferredTouch=!!options.interaction&&touch&&e.pointerType==='touch'&&element!==host;
  if(deferredTouch){holdTimer=setTimeout(()=>{holdTimer=null;if(!hasMoved)rollback();},350);}else{try{element.setPointerCapture(e.pointerId);}catch{/* Synthetic test inputs may have no active native pointer. */}e.preventDefault();}
 };
 const down=(e:PointerEvent)=>{
  if(!(e.target as Element).closest('.reader-turn-corner'))return;begin(e,point(e),host);e.preventDefault();if(dragging===null)try{host.setPointerCapture(e.pointerId);}catch{/* No native pointer for synthetic input. */}
 };
 const release=()=>{if(holdTimer){clearTimeout(holdTimer);holdTimer=null;}deferredTouch=false;if(dragging!==null&&capture?.hasPointerCapture(dragging))capture.releasePointerCapture(dragging);capture=null;};
 const moveAt=(e:PointerEvent,value:Point)=>{if(dragging!==e.pointerId||disposed)return;if(!enabled()){rollback();return;}if(!hasMoved){const dx=value.x-dragStart.x,dy=value.y-dragStart.y;if(Math.hypot(dx,dy)<=(deferredTouch?8:6))return;if(deferredTouch&&Math.abs(dy)>Math.abs(dx)){rollback();return;}hasMoved=true;if(holdTimer){clearTimeout(holdTimer);holdTimer=null;}if(deferredTouch){try{capture?.setPointerCapture(e.pointerId);}catch{}e.preventDefault();}tick(performance.now());input.startUserTouch(dragPoint(dragStart));}input.userMove(dragPoint(value),true);redraw();};
 const move=(e:PointerEvent)=>moveAt(e,point(e));
 const upAt=(e:PointerEvent,value:Point)=>{
  if(dragging!==e.pointerId||disposed)return;if(!enabled()){rollback();return;}release();dragging=null;if(!hasMoved){trigger(dragEdge===1?1:-1);return;}let end=dragPoint(value);
  // Portrait exposes only the right leaf. Map backward drags onto its hidden
  // left leaf and commit when the visible drag crosses the page midpoint.
  if(options.single&&hasMoved){const commit=dragEdge?value.x<options.width/2:value.x>options.width/2;end={x:dragEdge?(commit?-2:options.width-2):(commit?2:-options.width+2),y:value.y};input.userMove(end,true);}
  input.userStop(end);redraw();
 };
 const up=(e:PointerEvent)=>upAt(e,point(e));
 const rollback=()=>{if(dragging===null||disposed)return;release();dragging=null;if(!hasMoved)return;const edge=dragPoint({x:dragEdge?visibleWidth-2:2,y:dragStart.y});input.userMove(edge,true);input.userStop(edge);redraw();};
 const cancelPointer=(e:PointerEvent)=>{swipes.delete(e.pointerId);if(dragging===e.pointerId)rollback();};
 let lastWheel=-Infinity,wheelStarted=0,wheelAmount=0;
 const wheel=(event:WheelEvent)=>{if(disposed||options.enabled?.()===false||options.interaction?.canTurn('wheel')===false||document.querySelector('[aria-modal="true"],dialog[open]')||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||wheelControl(event.target)||selected()||Math.abs(event.deltaX)>Math.abs(event.deltaY)||!event.deltaY)return;const direction=event.deltaY>0?1:-1;if(options.canTurn?.(direction)===false)return;event.preventDefault();const now=performance.now();if(busy||dragging!==null||now-lastWheel<750)return;if(now-wheelStarted>180||Math.sign(wheelAmount)!==direction)wheelAmount=0;wheelStarted=now;wheelAmount+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?options.height:1);if(Math.abs(wheelAmount)>=35){lastWheel=now;wheelAmount=0;trigger(direction,'wheel');}};
 const contextMenu=()=>{swipes.clear();rollback();};
 const unsubscribe=options.interaction?.subscribe(()=>{if(!options.interaction?.canTurn('gesture'))contextMenu();});
 flip.on('changeState',redraw);host.addEventListener('pointerdown',down);host.addEventListener('pointermove',move);host.addEventListener('pointerup',up);host.addEventListener('pointercancel',cancelPointer);host.addEventListener('wheel',wheel,{passive:false});redraw();ready=true;
 const api={
  hasSelection:selected,
  bindFrame(frame:HTMLIFrameElement){const doc=frame.contentDocument;if(!doc||disposed)return()=>{};frames.add(frame);let origin:Point={x:0,y:0},screen:Point={x:0,y:0};
   const frameDown=(event:PointerEvent)=>{if(event.defaultPrevented||interactive(event.target))return;
   if(event.pointerType==='touch'&&!event.isPrimary){contextMenu();return;}
   const rect=frame.getBoundingClientRect(),book=host.getBoundingClientRect(),value={x:rect.left-book.left+event.clientX,y:rect.top-book.top+event.clientY},zone=Math.min(120,visibleWidth*.16);if(options.single&&event.pointerType==='touch'&&value.x>zone&&value.x<visibleWidth-zone){if(enabled()&&!busy&&dragging===null&&!selected()&&flip.getState()==='read')swipes.set(event.pointerId,{x:event.screenX,y:event.screenY,frame});return;}if(value.x>zone&&value.x<visibleWidth-zone)return;origin=value;screen={x:event.screenX,y:event.screenY};begin(event,value,doc.documentElement);};
   const value=(event:PointerEvent)=>({x:origin.x+event.screenX-screen.x,y:origin.y+event.screenY-screen.y});const frameMove=(event:PointerEvent)=>moveAt(event,value(event));const frameUp=(event:PointerEvent)=>{const swipe=swipes.get(event.pointerId);if(swipe){swipes.delete(event.pointerId);if(swipe.frame===frame&&!event.defaultPrevented&&!busy&&!selected()&&flip.getState()==='read'){const direction=horizontalSwipeDirection(event.screenX-swipe.x,event.screenY-swipe.y);if(direction)trigger(direction);}return;}upAt(event,value(event));};
   doc.addEventListener('pointerdown',frameDown);doc.addEventListener('pointermove',frameMove);doc.addEventListener('pointerup',frameUp);doc.addEventListener('pointercancel',cancelPointer);doc.addEventListener('wheel',wheel,{passive:false});doc.addEventListener('contextmenu',contextMenu);
   const cleanup=()=>{frames.delete(frame);for(const [pointerId,swipe] of swipes)if(swipe.frame===frame)swipes.delete(pointerId);bindings.delete(cleanup);if(capture===doc.documentElement)rollback();doc.removeEventListener('pointerdown',frameDown);doc.removeEventListener('pointermove',frameMove);doc.removeEventListener('pointerup',frameUp);doc.removeEventListener('pointercancel',cancelPointer);doc.removeEventListener('wheel',wheel);doc.removeEventListener('contextmenu',contextMenu);};bindings.add(cleanup);return cleanup;
  },
  stage(pages:HTMLElement[]){if(!disposed)stage(pages);},
  rebase(pages:HTMLElement[]){if(disposed)return;rebasing=true;try{flip.updateFromHtml(pages);options.pages=pages;flip.turnToPage(center);tick(performance.now());}finally{rebasing=false;}redraw();},
  request(direction:-1|1):Promise<void>{
   if(options.enabled?.()===false||options.interaction?.canTurn('button')===false||disposed||busy||dragging!==null)return Promise.resolve();tick(performance.now());busy=true;
   return new Promise<void>((done,fail)=>{resolve=done;reject=fail;try{if(options.reducedMotion){if(direction===1)flip.turnToNextPage();else flip.turnToPrevPage();}else{if(direction===1)flip.flipNext('bottom' as FlipCorner);else flip.flipPrev('bottom' as FlipCorner);}redraw();}catch(error){busy=false;resolve=reject=null;fail(error);}});
  },
  cancel(){contextMenu();},
  dispose(){if(disposed)return;rollback();swipes.clear();unsubscribe?.();disposed=true;cancelAnimationFrame(frame);for(const cleanup of [...bindings])cleanup();host.removeEventListener('pointerdown',down);host.removeEventListener('pointermove',move);host.removeEventListener('pointerup',up);host.removeEventListener('pointercancel',cancelPointer);host.removeEventListener('wheel',wheel);if(!committing){resolve?.();resolve=reject=null;}ui.removeHandlers();options.pages=[];flip.destroy();}
 };
 return api;
}
