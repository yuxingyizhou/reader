import * as T from 'three';
import {annotations,fitDistance} from './annotations';
import {navigation,type View} from './navigation';
export type {View} from './navigation';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

import type {Climate} from './conditions';
import {atmosphere,solarTime} from './climate';
import {palette} from './surfaces';
import {island,design} from './island';
import {cloudBanks} from './weather';
import {fleet,sailingBounds} from './voyage';
import {daylight,sea} from './ocean';

// Preserve existing chart coordinates (3 m per unit) and landmark transforms.
export const scaleFor=(style:number)=>[6.6,7.5,6,6.6,6,1.22][style];
const spacing=10.25;
export function positions(n:number){
 return layout(n).map(([x,z])=>[spacing*x,spacing*z]);
}
function layout(n:number){
 if(n===6)return [[-79.9/spacing,-21.25/spacing],[-.76,-6.1],[6.68,-4],[-5.15,5.04],[1.81,3.04],[9.03,3.29]];
 if(n===1)return [[0,0]];
 if(n===2)return [[-4.7,-.65],[4.7,.65]];
 if(n===3)return [[-5,-3.75],[5,-3.75],[0,4]];
 if(n===4)return [[-5.8,-2.6],[3,-5.1],[-3,5.1],[6.2,3.2]];
 return [[-9.6,-2.3],[-1.4,-5.8],[8.1,-3.1],[-5,5.3],[4.3,4.6]];
}

export function mount(canvas:HTMLCanvasElement,names:string[],labels:HTMLElement[],settings:{
 quality?:string;reading?:boolean;active:boolean;climate?:Climate;selected:number;paused:boolean;elapsed:number;view?:View;pick:(index:number,author?:string)=>void;fail:()=>void
}){
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(44,1,.035,740);
 const sky=new T.Color(),night=new T.Color('#3f648c'),day=new T.Color('#c1ebff');
 const hazeRange=new T.Fog(sky,128,239);scene.background=sky;scene.fog=hazeRange;
 const compact=navigator.hardwareConcurrency<=4||innerWidth<750;
 let quality=settings.quality,low=quality==='light'||(quality==='auto'&&compact);
 renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.99;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
 const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment(),env=pmrem.fromScene(room,.04);
 room.dispose();pmrem.dispose();scene.environment=env.texture;
 const clock={value:settings.elapsed},m=palette(clock),sun=daylight(scene,m,low);
 const climate=atmosphere(scene,low);
 const twilight=new T.Color('#ffba88'),overcast=new T.Color('#90a9be');
 let lastLight=-1;
 const lightTarget=new T.Vector3(),lodTarget=new T.Vector3();
 const lighting={value:1},rain={value:0};
 function build(names:string[]){
  const layer=new T.Group();
  const points=positions(names.length),wheels:T.Group[]=[];
  const scales=names.map((name,i)=>scaleFor(design(name,i)));
  const ocean=sea(clock,points,names,scales,lighting,rain,m.banks);ocean.scale.set(2,1,2);layer.add(ocean);
  const islands=names.map((name,i)=>{
   const terrain=island(design(name,i),i,m,low,wheels,()=>{if(!disposed){renderer.shadowMap.needsUpdate=true;dirty=true;wake();}});
   terrain.root.scale.setScalar(scales[i]);terrain.root.position.set(points[i][0],0,points[i][1]);layer.add(terrain.root);
   return terrain;
  });
  const boats=fleet(layer,islands,m,low);
  const bounds=islands.map(({root,vessel,shoreline})=>{
   if(vessel)return sailingBounds(root);
   // The submerged terrain skirts extend 25% beyond the shore. Fit the visible rim.
   root.updateWorldMatrix(true,true);
   const box=new T.Box3().setFromObject(shoreline!);
   box.min.y=0;
   box.max.y=3.2*root.scale.x;
   box.max.z=Math.max(box.max.z,root.position.z+root.scale.x*3.16);
   return box;
  });
  const overview=bounds.reduce((box,b)=>box.union(b),new T.Box3());

  return {layer,scales,ocean,islands,bounds,overview,boats,wheels};
 }
 const pages=new Map<string,ReturnType<typeof build>>();
 function page(list:string[]){
  const key=JSON.stringify(list);
  const chart=pages.get(key)??build(list);
  pages.delete(key);
  pages.set(key,chart);
  scene.add(chart.layer);
  return chart;
 }
 let {layer,scales,ocean,islands,bounds,overview,boats,wheels}=page(names);
 let mark=annotations(canvas,labels,islands.map(i=>i.vessel??i.root),scales);
 function release(parent:T.Object3D){
   parent.traverse(obj=>{
    if(obj instanceof T.InstancedMesh)obj.dispose();
    if(obj instanceof T.Mesh||obj instanceof T.Points||obj instanceof T.Line){
     obj.geometry.dispose();
      obj.material.dispose();
    }
    if(obj instanceof T.DirectionalLight)obj.shadow.dispose();
   });

 }
 const clouds=cloudBanks(scene,m.banks);
 const saved=settings.view;
 let disposed=false,w=0,h=0,dirty=true,move=false,last=settings.selected,hover=-1,raf=0,prev=0,lastShadow=-10,slow=0;
 const nav=navigation(canvas,camera,()=>{dirty=true;wake();},e=>{
  const index=find(e);if(index<0){settings.pick(-1);return;}
  const style=design(names[index],index);
  const local=hit.clone().sub(islands[index].root.position).divideScalar(scales[index]);
  const memorial=Math.hypot(local.x+(style===1?1.54:.59),local.z-(style===1?.21:.856))<(style===1 ? .614 : .75)&&local.y>.45;
  settings.pick(index,memorial?(style===2?'马克思':style===1?'鲁迅':undefined):undefined);
 });
 // One bounded flight volume per chart. Include both overview and close-up
 // poses, so drag, zoom and keyboard travel share the same limits.
 const limits=new T.Box3();
 function frameLimits(){
  const target=overview.getCenter(new T.Vector3());target.y=0;
  const vertical=names.length>=3&&camera.aspect<.88;
  const angle=vertical?1.29:1.02;
  const d=Math.max(...bounds.map(b=>fitDistance(b,target,camera,angle,vertical)));
  limits.copy(overview).expandByScalar(24);
  if(islands.some(i=>i.vessel)){
   limits.max.x+=42;limits.max.z+=44;limits.min.x-=19;
  }
  limits.min.y=.32;limits.max.y=Math.max(54,d*Math.sin(angle)*1.08);
  const reach=d*Math.cos(angle);
  if(vertical)limits.min.x=Math.min(limits.min.x,target.x-reach-6);
  else limits.max.z=Math.max(limits.max.z,target.z+reach+6);
  for(const b of bounds){
   const center=b.getCenter(new T.Vector3());center.y=0;
   const close=fitDistance(b,center,camera,.66,false);
   limits.max.z=Math.max(limits.max.z,center.z+close*Math.cos(.66)+5);
   limits.max.y=Math.max(limits.max.y,close*.69);
  }
 }
 function focus(i:number,instant:boolean){
  const vessel=islands[i]?.vessel;
  if(vessel){
   const hull=islands[i].asset?.localBounds;
   vessel.updateWorldMatrix(true,false);
   if(hull&&!hull.isEmpty())bounds[i].copy(hull).applyMatrix4(vessel.matrixWorld).expandByScalar(.45);
   else bounds[i].setFromObject(vessel).expandByScalar(.45);
  }
  // Refit the overview to the current mooring on reset.
  if(i<0){
   overview.makeEmpty();
   islands.forEach(({vessel},index)=>{
    if(vessel)bounds[index].copy(sailingBounds(islands[index].root));
    overview.union(bounds[index]);
   });
   frameLimits();
  }
  const box=bounds[i]??overview;
  const {x,z}=islands[i]?.vessel?.getWorldPosition(new T.Vector3())??box.getCenter(new T.Vector3());
  const portrait=i<0&&names.length>=3&&camera.aspect<.88;
  const pitch=portrait?1.29:i<0?1.02:.66;
  // Leave room below the projected island bounds for the permanent chart controls.
  const target=new T.Vector3(x,0,z);
  if(i<0&&!portrait)target.z+=(box.max.z-box.min.z)*.045;
  const distance=Math.max(...(i<0?bounds:[box]).map(b=>fitDistance(b,islands[i]?.vessel?b.getCenter(new T.Vector3()):target,camera,pitch,portrait)));
  nav.focus(x,target.z,distance,instant,i<0,portrait,vessel?box.getCenter(new T.Vector3()).y:undefined);dirty=true;wake();
 }
 function resize(){
  const reframe=!!w&&!!h&&canvas.clientHeight>0&&Math.abs(camera.aspect-canvas.clientWidth/canvas.clientHeight)>.03;
  w=canvas.clientWidth;h=canvas.clientHeight;
  if(!w||!h)return;
  camera.aspect=w/h;camera.updateProjectionMatrix();frameLimits();
  if(reframe&&settings.active)focus(last,settings.paused);
  const ratio=Math.min(devicePixelRatio,low?1:quality==='balanced'?1.1:1.5,Math.sqrt((low?600000:quality==='high'?2200000:1450000)/(w*h)));
  renderer.setDrawingBufferSize(w,h,ratio);
  dirty=true;
 }
 // Keep inertial list scrolling responsive without changing the user's pause setting.
 let quietUntil=0;
 const split=canvas.parentElement?.parentElement;
 function onGuideScroll(event:Event){
  if(event.target instanceof Element&&event.target.closest('aside'))quietUntil=performance.now()+180;
 }
 split?.addEventListener('scroll',onGuideScroll,{capture:true,passive:true});
 split?.addEventListener('wheel',onGuideScroll,{capture:true,passive:true});
 const observer=new ResizeObserver(()=>{resize();wake();});observer.observe(canvas);resize();
 if(saved){
  camera.position.set(saved.x,saved.y,saved.z);camera.rotation.set(saved.pitch,saved.yaw,0);
 }else {
  focus(last,true);
  if(!settings.paused&&last<0){camera.position.y*=1.09;focus(last,false);}
 }
 const ray=new T.Raycaster(),pointer=new T.Vector2(),hit=new T.Vector3(),plane=new T.Plane(new T.Vector3(0,1,0),0);
 function find(e:PointerEvent){
  const box=canvas.getBoundingClientRect();
  pointer.set((e.clientX-box.left)/w*2-1,1-(e.clientY-box.top)/h*2);
  ray.setFromCamera(pointer,camera);
  const moving=e.type==='pointerup'?-1:islands.findIndex(i=>i.vessel&&ray.intersectObject(i.vessel,true).some(h=>h.object.parent?.visible));
  if(moving>=0){hit.copy(ray.ray.origin);return moving;}
  if(e.type==='pointerup'){
   const nearest=ray.intersectObjects(islands.map(i=>i.root),true).find(h=>{
    for(let node:T.Object3D|null=h.object;node;node=node.parent)if(!node.visible)return false;
    return true;
   });
   if(nearest){
    hit.copy(nearest.point);let node=nearest.object;
    while(node.parent&&node.parent!==layer)node=node.parent;
    return islands.findIndex(i=>i.root===node);
   }
  }
  if(!ray.ray.intersectPlane(plane,hit))return -1;
  return islands.findIndex(({root},i)=>!islands[i].vessel&&Math.hypot(hit.x-root.position.x,(hit.z-root.position.z)/.78)<5.6*scales[i]&&islands[i].offshore?.((hit.x-root.position.x)/scales[i],(hit.z-root.position.z)/scales[i],0)===false);
 }
 let hoverAt=-100;
 canvas.onpointermove=e=>{
  if(!e.buttons&&e.timeStamp-hoverAt<50)return;
  hoverAt=e.timeStamp;
  const index=e.buttons?-1:find(e);
  if(index!==hover){hover=index;dirty=true;wake();canvas.style.cursor=index<0?'grab':'pointer';}
 };
 canvas.onpointerleave=()=>{hover=-1;dirty=true;wake();};
 const lost=(e:Event)=>{e.preventDefault();settings.fail();};
 canvas.addEventListener('webglcontextlost',lost);

 const previous=new T.Vector3(),local=new T.Vector3(),before=new T.Vector3();

 function draw(now:number){
  if(document.hidden||!settings.active){raf=0;prev=0;return;}
  if(quality!==settings.quality){
   quality=settings.quality;low=quality==='light'||quality==='auto'&&compact;slow=0;resize();
  }
  if(settings.paused&&!dirty&&!move){raf=0;return;}
  raf=requestAnimationFrame(animate);
  if(!dirty&&!move&&now<quietUntil)return;
  if(!w||!h||(!dirty&&!move&&(settings.paused||now-prev<(settings.reading?100:low?46:32))))return;
  const dt=prev?Math.min((now-prev)/1000,.2):0;prev=now;
  if(!settings.paused)settings.elapsed+=dt;
  const t=clock.value=settings.elapsed;
  if(last!==settings.selected){last=settings.selected;lastShadow=-10;focus(last,settings.paused);}
  move=nav.tick(dt);
  const eye=camera.position.clamp(limits.min,limits.max);
  for(const {root,height,obstacles} of islands){
   if(!height)continue;
   const s=root.scale.x,x=(eye.x-root.position.x)/s,z=(eye.z-root.position.z)/s;
   if(Math.abs(x)>6.4||Math.abs(z)>6.65)continue;
   local.set(x,eye.y/s,z);
   before.copy(previous).sub(root.position).divideScalar(s);
   for(const box of obstacles){
    if(!box.containsPoint(local))continue;
    if(before.y>=box.max.y)local.y=box.max.y+.015;
    else if(before.x<box.min.x||before.x>box.max.x)local.x=before.x;
    else if(before.z<box.min.z||before.z>box.max.z)local.z=before.z;
    else local.y=box.max.y+.015;
   }
   local.y=Math.max(local.y,height(local.x,local.z)+.46/s);
   eye.copy(local).multiplyScalar(s).add(root.position);
  }
  previous.copy(eye);
  hazeRange.near=Math.max(112,eye.y*1.33+44);
  hazeRange.far=hazeRange.near+118;
  const seaScale=Math.max(2,hazeRange.far/128);
  ocean.scale.set(seaScale,1,seaScale);
  ocean.position.set(eye.x,0,eye.z);
  camera.updateMatrixWorld();
  settings.view={yaw:camera.rotation.y,pitch:camera.rotation.x,x:eye.x,y:eye.y,z:eye.z};
  const solar=solarTime(t,settings.climate?.period);
  const air=climate(t,dt,settings.climate?.weather??'auto',settings.paused,w,solar);
  const daylightLevel=sun(solar,air.cloud,air.flash,islands[last]?.vessel?.getWorldPosition(lightTarget)??islands[last]?.root.position);
  lighting.value=daylightLevel;rain.value=air.rain;
  m.wet.value=air.wet;m.frost.value=air.frost;
  const {wind}=air,step=settings.paused?0:dt;
  m.breeze.value.set(wind.x,wind.z).multiplyScalar(wind.at(0,0));
  clouds(step,wind,air.cloud,daylightLevel,eye);
  const mist=Math.min(1,air.fog/.85);
  hazeRange.near=T.MathUtils.lerp(hazeRange.near,Math.max(3,eye.y*.6),mist);
  hazeRange.far=T.MathUtils.lerp(hazeRange.far,eye.y*1.35+45,mist);
  sky.copy(night).lerp(day,daylightLevel).lerp(twilight,3.5*daylightLevel*(1-daylightLevel)).lerp(overcast,air.cloud*.68);
  hazeRange.color.copy(sky);
  renderer.toneMappingExposure=1.01+.27*(1-daylightLevel);
  if((!move&&t-lastShadow>2)||lastShadow<0||Math.abs(solar-lastLight)>10){
   renderer.shadowMap.needsUpdate=true;lastShadow=t;lastLight=solar;
  }
  wheels.forEach((wheel,i)=>wheel.rotation.z=t*(.67+.05*i)+.13*Math.sin(t*.9)+.33);

  islands.forEach(({root,middle,detail,shoreline,animateTown,asset},i)=>{
   animateTown?.(t);
   const ship=islands[i].vessel;
   const distance=eye.distanceTo(ship?.getWorldPosition(lodTarget)??root.position)/scales[i];
   const mid=distance<(ship?48:17)*(middle.visible?1.08:1);
   middle.visible=mid;
   const near=distance<(ship?21:7.5)*(detail.visible?1.12:1);
   // Adaptive resolution may fall while the visitor is inspecting a landmark.
   const inspect=last===i&&w>=750&&navigator.hardwareConcurrency>4;
   detail.visible=near&&(!low||inspect);
   asset?.update(t,mid&&(!low||inspect),detail.visible);
   if(shoreline)shoreline.visible=i===last;
  });
  const ship=islands[last]?.vessel;
  const bx=ship?.position.x??0,bz=ship?.position.z??0;
  boats(t,step,wind);
  if(ship){
   nav.follow((ship.position.x-bx)*scales[last],(ship.position.z-bz)*scales[last]);
   camera.updateMatrixWorld();
  }
  mark(camera,w,h,last,hover);
  renderer.render(scene,camera);dirty=false;
  canvas.dataset.frame=String(renderer.info.render.frame);
  canvas.dataset.calls=String(renderer.info.render.calls);
  canvas.dataset.triangles=String(renderer.info.render.triangles);
  slow=dt>.065?slow+1:Math.max(0,slow-1);
  if(quality==="auto"&&!low&&slow>=8){low=true;resize();}
 }
 function wake(){if(!raf&&!document.hidden)raf=requestAnimationFrame(animate);}
 function animate(now:number){try{draw(now);}catch{cancelAnimationFrame(raf);settings.fail();}}
 function visibility(){cancelAnimationFrame(raf);prev=0;dirty=true;if(!document.hidden)raf=requestAnimationFrame(animate);}
 document.addEventListener('visibilitychange',visibility);visibility();
 return {
  switchGroup(list:string[],buttons:HTMLElement[]){
   layer.removeFromParent();
   names=list;labels=buttons;
   ({layer,scales,ocean,islands,bounds,overview,boats,wheels}=page(names));
   // Keep the preceding chart warm without retaining an unbounded set of meshes.
   if(pages.size>2){
    const [key,old]=pages.entries().next().value!;
    pages.delete(key);release(old.layer);old.layer.clear();
   }
   mark=annotations(canvas,labels,islands.map(i=>i.vessel??i.root),scales);
   last=settings.selected;hover=-1;renderer.shadowMap.needsUpdate=true;
   frameLimits();focus(last,true);
  },
  invalidate(){dirty=true;wake();},
  refocus(){focus(last,settings.paused);},
  reset(){last=-1;lastShadow=-10;focus(-1,false);},
  dispose(){
   split?.removeEventListener('scroll',onGuideScroll,true);
   split?.removeEventListener('wheel',onGuideScroll,true);
   disposed=true;cancelAnimationFrame(raf);observer.disconnect();document.removeEventListener('visibilitychange',visibility);
   canvas.removeEventListener('webglcontextlost',lost);
   canvas.onpointermove=canvas.onpointerleave=null;
   nav.dispose();
   for(const chart of pages.values()){
    release(chart.layer);chart.layer.clear();chart.layer.removeFromParent();
   }
   pages.clear();release(scene);scene.clear();
   m.dispose();env.dispose();renderer.dispose();if(!renderer.getContext().isContextLost())renderer.forceContextLoss();
  }
 };
}
