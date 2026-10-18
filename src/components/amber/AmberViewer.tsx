'use client';
import {useEffect,useRef,useState} from 'react';
import {RotateCcw,ChevronLeft,ChevronRight} from 'lucide-react';
import {createAmberStudio} from './model';

export default function AmberViewer({variant,title}:{variant:number;title:string}){
 const canvas=useRef<HTMLCanvasElement>(null),host=useRef<HTMLDivElement>(null),studio=useRef<ReturnType<typeof createAmberStudio>|null>(null);
 const rotation=useRef({yaw:-.18,pitch:.08}),frame=useRef<number|null>(null),drag=useRef<{id:number;x:number;y:number;yaw:number;pitch:number}|null>(null);
 const [ready,setReady]=useState(false),[failed,setFailed]=useState(false);
 function invalidate(){if(frame.current!==null)return;frame.current=requestAnimationFrame(()=>{frame.current=null;try{studio.current?.render(rotation.current.yaw,rotation.current.pitch);}catch{setReady(false);setFailed(true);}});}
 function turn(amount:number){rotation.current.yaw+=amount;invalidate();}
 function reset(){rotation.current={yaw:-.18,pitch:.08};invalidate();}
 useEffect(()=>{
  let active=true,instance:ReturnType<typeof createAmberStudio>|null=null;
  const c=canvas.current!,h=host.current!;
  function fail(){if(!active)return;setReady(false);setFailed(true);if(frame.current!==null){cancelAnimationFrame(frame.current);frame.current=null;}studio.current=null;instance?.dispose();instance=null;}
  const lost=(event:Event)=>{event.preventDefault();fail();};c.addEventListener('webglcontextlost',lost);
  let resize:ResizeObserver|undefined;
  try{
   instance=createAmberStudio(c,variant);studio.current=instance;
   const measure=()=>{if(!instance)return false;try{instance.resize(h.clientWidth,h.clientHeight,window.devicePixelRatio);instance.render(rotation.current.yaw,rotation.current.pitch);return true;}catch{fail();return false;}};
   if(measure()){resize=new ResizeObserver(()=>{if(active)measure();});resize.observe(h);setReady(true);}
  }catch{fail();}
  return()=>{active=false;resize?.disconnect();c.removeEventListener('webglcontextlost',lost);if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;studio.current=null;instance?.dispose();instance=null;};
 },[variant]);
 return <div className="amber-interactive">
  <div ref={host} className={`amber-canvas-host ${ready?'is-ready':''}`}>
   <canvas ref={canvas} data-amber-canvas="true" aria-label={`《${title}》的三维琥珀，可拖动或使用方向键旋转`} tabIndex={ready?0:-1}
    onKeyDown={e=>{if(!ready)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();turn(e.key==='ArrowLeft'?-.18:.18);}else if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();rotation.current.pitch=Math.max(-.5,Math.min(.5,rotation.current.pitch+(e.key==='ArrowUp'?-.1:.1)));invalidate();}else if(e.key==='Home'){e.preventDefault();reset();}}}
    onPointerDown={e=>{if(!ready||!e.isPrimary||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,...rotation.current};}}
    onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;rotation.current={yaw:d.yaw+(e.clientX-d.x)*.008,pitch:Math.max(-.5,Math.min(.5,d.pitch+(e.clientY-d.y)*.006))};invalidate();}}
    onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}/>
  </div>
  <div className="amber-viewer-tools">
   <p role="status">{failed?'暂时无法打开三维视图，仍可查看预览和笔记。':ready?'拖动琥珀，换个角度看看。也可以使用方向键。':'正在点亮琥珀…'}</p>
   {ready&&<div><button aria-label="向左旋转琥珀" onClick={()=>turn(-.3)}><ChevronLeft size={18}/></button><button onClick={reset}><RotateCcw size={14}/>复位</button><button aria-label="向右旋转琥珀" onClick={()=>turn(.3)}><ChevronRight size={18}/></button></div>}
  </div>
 </div>;
}
