import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {build} from './world'

function landscape(n){
 const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1024
 const ctx=canvas.getContext('2d')
 const wash=ctx.createLinearGradient(0,0,0,1024)
 wash.addColorStop(0,n===2?'#f8ddbd':'#b3d3da')
 wash.addColorStop(.31,'#fff8e8');wash.addColorStop(.65,'#e9e7db');wash.addColorStop(1,'#ddd2bf')
 ctx.fillStyle=wash;ctx.fillRect(0,0,2048,1024)
 for(let i=0;i<4;i++){
  const y=175+i*87
  const gradient=ctx.createLinearGradient(0,y-100,0,y+104)
  gradient.addColorStop(0,['#8faeb570','#6e99a077','#62848c55','#758b853d'][i]);gradient.addColorStop(1,'#fffbea00')
  ctx.fillStyle=gradient;ctx.beginPath();ctx.moveTo(0,900)
  for(let x=0;x<=2048;x++){
   const a=x/78+i*34
   ctx.lineTo(x,y+58*Math.sin(a)+33*Math.sin(a*1.86)+13*Math.sin(a*4.2)+5*Math.cos(a*13)+1.7*Math.sin(a*45))
  }
  ctx.lineTo(2048,900);ctx.fill()
 }
 const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;return tex
}
function sky(){
 const data=new Float32Array(128*64*4)
 for(let i=0;i<8192;i++){
  const y=Math.floor(i/128)/64,x=i%128/128,v=.12+y*.78+4*Math.exp(-((x-.24)**2+(y-.74)**2)*152)
  data.set([v,v*.94,v*.84,1],4*i)
 }
 const t=new T.DataTexture(data,128,64,T.RGBAFormat,T.FloatType)
 t.mapping=T.EquirectangularReflectionMapping;t.needsUpdate=true;return t
}
export function mount(el,n,lowPower=false){
 const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',alpha:false})
 const canvas=renderer.domElement;el.append(canvas)
 canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none'
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.1,110)
 scene.background=landscape(n);scene.environment=sky();scene.environmentIntensity=.47
 const group=n===6
 scene.add(new T.HemisphereLight(0xfff6e7,0xffdbb8,1.67))
 const sun=new T.DirectionalLight(n===2?0xffe1b7:0xffefd3,2.33)
 sun.position.set(-6,11,6);sun.castShadow=true
 const size=group?11:8
 Object.assign(sun.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:.1,far:36})
 sun.shadow.mapSize.setScalar(lowPower?1024:2048)
 sun.shadow.bias=-.00025;sun.shadow.normalBias=.015;sun.shadow.radius=3
 scene.add(sun)
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
 sun.shadow.autoUpdate=false;sun.shadow.needsUpdate=true
 const m=build(scene,n)
 for(const [x,y,z] of m.seats){
  const l=new T.PointLight(0xffb34d,group?.87:2.18,2.55,1.7)
  l.position.set(x+.32,y+.73,z+(z>0?-.64:.63));scene.add(l)
 }
 const controls=new OrbitControls(cam,canvas)
 controls.enablePan=false;controls.enableDamping=true;controls.dampingFactor=.13
 controls.minPolarAngle=.53;controls.maxPolarAngle=1.37
 controls.minAzimuthAngle=-1.25;controls.maxAzimuthAngle=1.25
 controls.minZoom=.76;controls.maxZoom=3.25
 controls.target.set(0,group?2.33:1.74,0)
 function pose(angle=n===2?.14:.29,elevation=group?.48:.395,zoom=1,at=group?2.55:1.96){
  controls.target.y=at
  cam.position.setFromSphericalCoords(30,Math.PI/2-elevation,angle).add(controls.target)
  cam.zoom=zoom;cam.updateProjectionMatrix();controls.update()
 }
 pose()
 let dirty=true,active=true,frame,last=-1
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches||lowPower
 const resize=()=>{
  const w=el.clientWidth,h=el.clientHeight
  if(!w||!h)return
  const ratio=w/h,span=Math.max(group?16:12.34,(group?19.1:n===2?15.63:13.65)/ratio)
  Object.assign(cam,{left:-span*ratio/2,right:span*ratio/2,top:span/2,bottom:-span/2})
  cam.updateProjectionMatrix()
  renderer.setPixelRatio(Math.min(devicePixelRatio,lowPower?1:2,Math.sqrt(2900000/(w*h))))
  renderer.setSize(w,h,false)
  dirty=true
 }
 const observer=new ResizeObserver(resize);observer.observe(el);resize()
 const visible=new IntersectionObserver(e=>{active=e[0].isIntersecting});visible.observe(el)
 controls.addEventListener('change',()=>dirty=true)
 function draw(now){
  frame=requestAnimationFrame(draw)
  if(!active||document.hidden)return
  controls.update()
  if(!dirty&&(reduced||now-last<32))return
  last=now;dirty=false
  const t=reduced?0:now*.001
  m.time.value=t;m.motion.forEach(fn=>fn(t))
  renderer.render(scene,cam)
 }
 draw(0)
 return {pose,cam,renderer,seats:m.seats,dispose(){
  cancelAnimationFrame(frame);controls.dispose();observer.disconnect();visible.disconnect()
  const dispose=new Set([scene.background,scene.environment,sun.shadow])
  scene.traverse(o=>{
   if(o.isInstancedMesh)dispose.add(o)
   if(o.geometry&&!o.isSprite)dispose.add(o.geometry)
   if(o.material){
    dispose.add(o.material)
    if(o.material.map)dispose.add(o.material.map)
    if(o.material.gradientMap)dispose.add(o.material.gradientMap)
   }
  })
  dispose.forEach(o=>o.dispose());renderer.dispose();canvas.remove()
 }}
}
