import * as T from 'three';

export type View={x:number;y:number;z:number;yaw:number;pitch:number};

// Jiangnan gestures: press slop, single drag, two-pointer centroid and span.
// Rotate at the eye instead of orbiting an island. Never lock the cursor.
export function navigation(canvas:HTMLCanvasElement,camera:T.PerspectiveCamera,wake:()=>void,pick:(e:PointerEvent)=>void){
 const points=new Map<number,PointerEvent>(),keys=new Set<string>();
 const ray=new T.Raycaster(),cursor=new T.Vector2(),end=new T.Vector3(),look=new T.Vector3();
 let press:PointerEvent|undefined,flight=false,goalPitch=0,goalYaw=0;
 const abort=new AbortController(),opts={signal:abort.signal};
 camera.rotation.order='YXZ';
 let pivot:T.Vector3|undefined;
 const height=()=>Math.max(.25,camera.position.y);

 function change(){flight=false;wake();}
 function pan(dx:number,dy:number){
  pivot=undefined;
  const unit=2*height()*Math.tan(camera.fov*Math.PI/360)/canvas.clientHeight;
  camera.translateX(-dx*unit);camera.translateY(dy*unit);
 }
 function dolly(x:number,y:number,factor:number){
  const box=canvas.getBoundingClientRect();
  cursor.set((x-box.left)*2/box.width-1,1-(y-box.top)*2/box.height);
  camera.updateMatrixWorld();ray.setFromCamera(cursor,camera);
  const dir=ray.ray.direction;
  camera.position.addScaledVector(dir,height()/Math.max(.35,-dir.y)*T.MathUtils.clamp(1-1/factor,-.75,.8));
  change();
 }
 canvas.addEventListener('wheel',e=>{
  e.preventDefault();
  const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);
  dolly(e.clientX,e.clientY,Math.exp(-pixels*(e.ctrlKey||e.metaKey ? .01:.0015)));
 },{...opts,passive:false});
 canvas.addEventListener('contextmenu',e=>e.preventDefault(),opts);
 canvas.addEventListener('pointerdown',e=>{
  canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
  points.set(e.pointerId,e);press=points.size===1?e:undefined;
  change();
 },opts);
 canvas.addEventListener('pointermove',e=>{
  const p=points.get(e.pointerId);if(!p)return;
  if(press&&Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)<(e.pointerType==='mouse'?5:10))return;
  press=undefined;points.set(e.pointerId,e);
  const dx=e.clientX-p.clientX,dy=e.clientY-p.clientY;
  if(points.size===2){
   const q=Array.from(points.values()).find(a=>a.pointerId!==e.pointerId)!;
   const span=(a:PointerEvent)=>Math.hypot(a.clientX-q.clientX,a.clientY-q.clientY);
   pan(dx/2,dy/2);
   if(span(p)>1&&span(e)>1)dolly((q.clientX+e.clientX)/2,(q.clientY+e.clientY)/2,span(e)/span(p));
  }else if(e.buttons&6||e.ctrlKey)pan(dx,dy);
  else{
   const offset=pivot?camera.position.clone().sub(pivot).applyQuaternion(camera.quaternion.clone().invert()):null;
   camera.rotation.y-=T.MathUtils.degToRad(dx*.4);
   camera.rotation.x=T.MathUtils.clamp(camera.rotation.x-T.MathUtils.degToRad(dy*.3),-1.57,1.57);
   if(pivot&&offset)camera.position.copy(offset.applyQuaternion(camera.quaternion).add(pivot));
  }
  change();
 },opts);
 function release(e:PointerEvent){
  if(!points.delete(e.pointerId))return;
  if(e.type==='pointerup'&&press?.button===0&&!press.ctrlKey&&Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)<(e.pointerType==='mouse'?5:10))pick(e);
  press=undefined;
 }
 for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)canvas.addEventListener(event,release,opts);
 canvas.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||! /^(Key[WASDQE]|Arrow(Left|Right|Up|Down)|Shift(Left|Right))$/.test(e.code))return;
  e.preventDefault();keys.add(e.code);change();
 },opts);
 canvas.addEventListener('keyup',e=>keys.delete(e.code),opts);
 const clear=()=>{keys.clear();points.clear();press=undefined;};
 window.addEventListener('blur',clear,opts);canvas.addEventListener('blur',clear,opts);
 document.addEventListener('visibilitychange',clear,opts);
 return {
  follow(dx:number,dz:number){camera.position.x+=dx;camera.position.z+=dz;end.x+=dx;end.z+=dz;},
  focus(x:number,z:number,distance:number,instant:boolean,overview:boolean,portrait=false,centerY?:number){
   pivot=overview?undefined:new T.Vector3(x,centerY??0,z);
   const vertical=overview&&portrait;
   goalYaw=vertical?-Math.PI/2:0;
   goalPitch=vertical?-1.29:overview?-1.02:-.66;
   const reach=distance*Math.cos(goalPitch);
   end.set(x+reach*Math.sin(goalYaw),(centerY??(overview?0:distance*.062))-distance*Math.sin(goalPitch),z+reach*Math.cos(goalYaw));
   if(instant){camera.position.copy(end);camera.rotation.set(goalPitch,goalYaw,0);}
   flight=!instant;
  },
  tick(dt:number){
   if(flight){
    const a=1-Math.exp(-dt*6);
    camera.position.lerp(end,a);
    camera.rotation.x+=(goalPitch-camera.rotation.x)*a;
    const turn=camera.rotation.y-goalYaw;
    camera.rotation.y=goalYaw+(1-a)*Math.atan2(Math.sin(turn),Math.cos(turn));
    flight=camera.position.distanceToSquared(end)>.00001||Math.abs(camera.rotation.y-goalYaw)+Math.abs(camera.rotation.x-goalPitch)>.001;
   }
   const k=(...codes:string[])=>Number(codes.some(c=>keys.has(c)));
   const speed=dt*1.5*(k('ShiftLeft','ShiftRight')?3:1)*T.MathUtils.clamp(height()*.85,1.8,22);
   look.set(k('KeyD','ArrowRight')-k('KeyA','ArrowLeft'),0,k('KeyS','ArrowDown')-k('KeyW','ArrowUp')).applyQuaternion(camera.quaternion);
   look.y+=k('KeyE')-k('KeyQ');camera.position.addScaledVector(look.clampLength(0,1),speed);

   return flight||keys.size>0;
  },
  dispose(){abort.abort();}
 };
}