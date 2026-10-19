import {PageFlip} from 'page-flip/dist/js/page-flip.module.js';
import type {SizeType,FlipCorner} from 'page-flip';

export function createPageTurner(host:HTMLElement,options:{width:number;height:number;reducedMotion:boolean;pages:HTMLElement[];onCommit:(direction:-1|1,requested:boolean)=>Promise<void>;onError?:(error:unknown)=>void;enabled?:()=>boolean}){
 let disposed=false,busy=false,ready=false,committing=false,resolve:(()=>void)|null=null,reject:((error:unknown)=>void)|null=null,frame=0;
 const flip=new PageFlip(host,{width:options.width,height:options.height,size:'fixed' as SizeType,startPage:2,showCover:false,usePortrait:false,drawShadow:true,maxShadowOpacity:.3,flippingTime:650,autoSize:true,mobileScrollSupport:false,disableFlipByClick:true,clickEventForward:false,useMouseEvents:false,showPageCorners:false});
 flip.on('flip',event=>{
  const index=Number(event.data);if(!ready||disposed||committing||index===2)return;
  const direction=index<2?-1:1;busy=committing=true;
  void options.onCommit(direction,Boolean(resolve)).then(()=>resolve?.(),error=>{reject?.(error);options.onError?.(error);}).finally(()=>{busy=committing=false;resolve=null;reject=null;});
 });
 // page-flip 2.0.7 does not cancel its permanent RAF in destroy(). Capture
 // startup synchronously and drive its pinned renderer only during movement.
 const nativeFrame=window.requestAnimationFrame;
 try{window.requestAnimationFrame=()=>0;flip.loadFromHTML(options.pages);}finally{window.requestAnimationFrame=nativeFrame;}
 type Point={x:number;y:number};
 const renderer=flip.getRender() as unknown as {render:(time:number)=>void};
 const input=flip as unknown as {startUserTouch:(point:Point)=>void;userMove:(point:Point,touch:boolean)=>void;userStop:(point:Point,swipe?:boolean)=>void};
 let lastFrameTime=0;
 const tick=(time:number)=>{lastFrameTime=Math.max(lastFrameTime,time);renderer.render(lastFrameTime);};
 const draw=(time:number)=>{if(disposed)return;tick(time);if(!disposed&&flip.getState()!=='read')frame=nativeFrame(draw);else frame=0;};
 const redraw=()=>{if(!disposed&&!frame)frame=nativeFrame(draw);};
 const point=(e:PointerEvent)=>{const box=host.getBoundingClientRect();return {x:e.clientX-box.left,y:e.clientY-box.top};};
 let dragging:number|null=null,dragEdge=1;
 const down=(e:PointerEvent)=>{
  if(options.enabled?.()===false||busy||disposed||e.button!==0||!(e.target as Element).closest('.reader-turn-corner'))return;
  dragging=e.pointerId;dragEdge=point(e).x<options.width?0:1;host.setPointerCapture(e.pointerId);tick(performance.now());input.startUserTouch(point(e));e.preventDefault();
 };
 const move=(e:PointerEvent)=>{if(dragging!==e.pointerId||disposed)return;input.userMove(point(e),true);redraw();};
 const up=(e:PointerEvent)=>{if(dragging!==e.pointerId||disposed)return;dragging=null;if(host.hasPointerCapture(e.pointerId))host.releasePointerCapture(e.pointerId);input.userStop(point(e));redraw();};
 const rollback=()=>{if(dragging===null||disposed)return;const id=dragging;dragging=null;const edge={x:dragEdge?options.width*2-2:2,y:options.height-8};input.userMove(edge,true);input.userStop(edge);if(host.hasPointerCapture(id))host.releasePointerCapture(id);redraw();};
 const cancelPointer=(e:PointerEvent)=>{if(dragging===e.pointerId)rollback();};
 flip.on('changeState',redraw);host.addEventListener('pointerdown',down);host.addEventListener('pointermove',move);host.addEventListener('pointerup',up);host.addEventListener('pointercancel',cancelPointer);redraw();ready=true;
 return {
  request(direction:-1|1):Promise<void>{
   if(options.enabled?.()===false||disposed||busy||dragging!==null)return Promise.resolve();tick(performance.now());busy=true;
   return new Promise<void>((done,fail)=>{resolve=done;reject=fail;try{if(options.reducedMotion){if(direction===1)flip.turnToNextPage();else flip.turnToPrevPage();}else{if(direction===1)flip.flipNext('bottom' as FlipCorner);else flip.flipPrev('bottom' as FlipCorner);}redraw();}catch(error){busy=false;resolve=reject=null;fail(error);}});
  },
  cancel(){rollback();},
  dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(frame);host.removeEventListener('pointerdown',down);host.removeEventListener('pointermove',move);host.removeEventListener('pointerup',up);host.removeEventListener('pointercancel',cancelPointer);if(!committing){resolve?.();resolve=reject=null;}flip.destroy();}
 };
}
