import {PageFlip} from 'page-flip/dist/js/page-flip.module.js';
import type {SizeType,FlipCorner} from 'page-flip';

export function createPageTurner(host:HTMLElement,options:{width:number;height:number;single?:boolean;reducedMotion:boolean;pages:HTMLElement[];onCommit:(direction:-1|1,requested:boolean)=>Promise<void>;onError?:(error:unknown)=>void;enabled?:()=>boolean}){
 const center=options.single?1:2,visibleWidth=options.width*(options.single?1:2);
 let disposed=false,busy=false,ready=false,committing=false,rebasing=false,resolve:(()=>void)|null=null,reject:((error:unknown)=>void)|null=null,frame=0;
 const flip=new PageFlip(host,{width:options.width,height:options.height,size:'fixed' as SizeType,startPage:center,showCover:false,usePortrait:Boolean(options.single),drawShadow:true,maxShadowOpacity:.3,flippingTime:650,autoSize:true,mobileScrollSupport:false,disableFlipByClick:true,clickEventForward:false,useMouseEvents:false,showPageCorners:false});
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
 let lastFrameTime=0;
 const tick=(time:number)=>{lastFrameTime=Math.max(lastFrameTime,time);renderer.render(lastFrameTime);};
 const draw=(time:number)=>{if(disposed)return;tick(time);if(!disposed&&flip.getState()!=='read')frame=nativeFrame(draw);else frame=0;};
 const redraw=()=>{if(!disposed&&!frame)frame=nativeFrame(draw);};
 const point=(e:PointerEvent)=>{const box=host.getBoundingClientRect();return {x:e.clientX-box.left,y:e.clientY-box.top};};
 let dragging:number|null=null,dragEdge=1,dragStart:Point={x:0,y:0},hasMoved=false;
 const dragPoint=(value:Point)=>options.single&&dragEdge===0?{...value,x:value.x-options.width}:value;
 const down=(e:PointerEvent)=>{
  if(options.enabled?.()===false||busy||disposed||e.button!==0||!(e.target as Element).closest('.reader-turn-corner'))return;
  dragging=e.pointerId;dragStart=point(e);hasMoved=false;dragEdge=dragStart.x<visibleWidth/2?0:1;host.setPointerCapture(e.pointerId);tick(performance.now());input.startUserTouch(dragPoint(dragStart));e.preventDefault();
 };
 const move=(e:PointerEvent)=>{if(dragging!==e.pointerId||disposed)return;const value=point(e);if(Math.hypot(value.x-dragStart.x,value.y-dragStart.y)>5)hasMoved=true;input.userMove(dragPoint(value),true);redraw();};
 const up=(e:PointerEvent)=>{
  if(dragging!==e.pointerId||disposed)return;dragging=null;if(host.hasPointerCapture(e.pointerId))host.releasePointerCapture(e.pointerId);
  const value=point(e);let end=dragPoint(value);
  // Portrait exposes only the right leaf. Map backward drags onto its hidden
  // left leaf and commit when the visible drag crosses the page midpoint.
  if(options.single&&hasMoved){const commit=dragEdge?value.x<options.width/2:value.x>options.width/2;end={x:dragEdge?(commit?-2:options.width-2):(commit?2:-options.width+2),y:value.y};input.userMove(end,true);}
  input.userStop(end);redraw();
 };
 const rollback=()=>{if(dragging===null||disposed)return;const id=dragging;dragging=null;const edge=dragPoint({x:dragEdge?visibleWidth-2:2,y:options.height-8});input.userMove(edge,true);input.userStop(edge);if(host.hasPointerCapture(id))host.releasePointerCapture(id);redraw();};
 const cancelPointer=(e:PointerEvent)=>{if(dragging===e.pointerId)rollback();};
 flip.on('changeState',redraw);host.addEventListener('pointerdown',down);host.addEventListener('pointermove',move);host.addEventListener('pointerup',up);host.addEventListener('pointercancel',cancelPointer);redraw();ready=true;
 return {
  stage(pages:HTMLElement[]){if(!disposed)stage(pages);},
  rebase(pages:HTMLElement[]){if(disposed)return;rebasing=true;try{flip.updateFromHtml(pages);options.pages=pages;flip.turnToPage(center);tick(performance.now());}finally{rebasing=false;}redraw();},
  request(direction:-1|1):Promise<void>{
   if(options.enabled?.()===false||disposed||busy||dragging!==null)return Promise.resolve();tick(performance.now());busy=true;
   return new Promise<void>((done,fail)=>{resolve=done;reject=fail;try{if(options.reducedMotion){if(direction===1)flip.turnToNextPage();else flip.turnToPrevPage();}else{if(direction===1)flip.flipNext('bottom' as FlipCorner);else flip.flipPrev('bottom' as FlipCorner);}redraw();}catch(error){busy=false;resolve=reject=null;fail(error);}});
  },
  cancel(){rollback();},
  dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(frame);host.removeEventListener('pointerdown',down);host.removeEventListener('pointermove',move);host.removeEventListener('pointerup',up);host.removeEventListener('pointercancel',cancelPointer);if(!committing){resolve?.();resolve=reject=null;}ui.removeHandlers();options.pages=[];flip.destroy();}
 };
}
