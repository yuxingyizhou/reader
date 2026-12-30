// Adapted from Jiangnan's season, weather, wind and cloud actors.
// Copyright 2026 与星以舟, MIT (public/atlas/jiangnan-LICENSE.txt).
import * as T from 'three';
import type {Weather} from './conditions';

const tau=Math.PI*2;
const smooth=(x:number)=>T.MathUtils.smoothstep(x,0,1);
function rand(i:number,key:number){
 let x=Math.imul(i+723,key*173+375593);
 x=Math.imul(x^(x>>>16),0x45d9f3b);
 return ((x^(x>>>16))>>>0)/4294967296;
}
const odds={
 clear:[.32,.5,.24,.2],cloud:[.18,.18,.22,.22],rain:[.3,.1,.26,.04],
 storm:[.02,.07,.02,0],fog:[.1,.03,.14,.08],wind:[.08,.12,.1,.04],snow:[0,0,.02,.42]
};
type Kind=keyof typeof odds;
export function season(t:number){
 const stage=(1/3+t/5400)%4,i=Math.floor(stage),f=stage-i;
 const weights=[0,0,0,0];
 const edge=smooth((Math.min(f,1-f)+.1)/.2);
 weights[i]=edge;weights[(i+(f<.5?3:1))%4]=1-edge;
 const cold=weights[3]+weights[2]*.55*smooth((f-.6)/.4)+weights[0]*.6*(1-smooth(f/.3));
 return {weights,cold};
}
function choose(i:number,t:number,firstWinter:boolean):Kind{
 const {weights,cold}=season(t);
 if(firstWinter)return 'snow';
 const kinds=Object.keys(odds) as Kind[];
 const chances=kinds.map(k=>odds[k].reduce((v,n,j)=>v+n*weights[j],0)*(k==='snow'&&weights[3]<=.5?smooth((cold-.3)/.2):1));
 let pick=rand(i,11)*chances.reduce((x,y)=>x+y);
 return kinds.find((_,j)=>(pick-=chances[j])<0)??'clear';
}
export function forecast(t:number,mode:Weather){
 if(mode!=='auto')return {kind:mode,strength:.75};
 let end=0,kind:Kind='clear',winter=false;
 for(let i=0;;i++){
  if(i){
   const now=season(end).weights[3]>.5;
   kind=choose(i,end,now&&!winter);winter=now;
  }
  end+=160*(1+.45*(2*rand(i,13)-1));
  if(t<end)return {kind,strength:rand(i,29)};
 }
}
export function weatherTarget(t:number,mode:Weather,solar:number){
 const {kind,strength}=forecast(t,mode);
 // Cloud, precipitation, mist, gust.
 const [cloud,precip,fog,gust]={
  clear:[0,0,0,0],cloud:[.62,0,0,.1],rain:[.8,.45+.4*strength,0,.2],
  storm:[1,1,0,.85],fog:[.3,0,.85,0],wind:[.25,0,0,.9],snow:[.45,.55+.4*strength,.1,.05]
 }[kind];
 const cold=season(t).cold;
 const ice=mode==='auto'?smooth((cold-.45)/.2):Number(mode==='snow');
 const sun=Math.cos(solar*tau/1800);
 return {kind,cloud,rain:precip*(1-ice),snow:precip*ice,fog:fog*(mode==='auto'?1-.7*smooth(sun):1),gust,
  melt:mode==='snow'?0:1-smooth((cold-.4)/.2)};
}
export function lightning(t:number,rain:number){
 if(rain<=.3)return 0;
 for(let i=Math.floor(t/7);i>=Math.floor(t/7)-1;i--){
  const age=t-7*i-rand(i,17)*6;
  if(age>=0&&age<.6&&rand(i,23)<rain*.75)return age<.07?1:age<.14?.35:age<.22?.8:.5*(.6-age)/.38;
 }
 return 0;
}
export function windField(t:number,gust:number){
 const wave=(period:number,key:number)=>Math.sin(tau*(t/period+rand(0,key)));
 const angle=tau*rand(0,2)+.7*(.62*wave(97,3)+.38*wave(41,5));
 const x=Math.cos(angle),z=Math.sin(angle);
 const base=.28+.12*(.65*wave(23,7)+.35*wave(7.3,3))+gust*.63;
 function at(px:number,pz:number){
  let speed=base;
  for(let i=Math.floor(t/14)+1;i>=Math.max(0,Math.floor(t/14)-3);i--){
   const age=t-i*14-(rand(i,31)-.5)*14*.66;
   if(age<0||age>30)continue;
   const d=px*x+pz*z+80-age*6;
   speed+=.7*(.45+.55*rand(i,37))*Math.exp(-((d/(d>0?2:8))**2));
  }
  return Math.min(1.2,speed);
 }
 return {x,z,at};
}
export type Wind=ReturnType<typeof windField>;

// One shared projection for land and water, each vec4 holds centre, radius and opacity.
export const cloudShader=`
 uniform vec4 banks[3];
 float shadowCloud(vec2 p){
  float shade=0.;
  for(int i=0;i<3;i++){
   vec2 v=(p-banks[i].xy)/banks[i].z;
   shade+=banks[i].w*(1.-smoothstep(.08,1.,dot(v,v)));
  }
  return min(.32,shade);
 }`;
export function cloudBanks(scene:T.Scene,banks:T.Vector4[]){
 const clouds=banks.map((_,i)=>{
  const length=4+2.5*rand(i,41),width=2+1.2*rand(i,43);
  const count=5+Math.floor(rand(i,47)*3);
  const lobes=Array.from({length:count},(_,k)=>{
   const s=k/(count-1)-.5,id=i*10+k;
   return {dx:s*length*2+(rand(id,51)-.5)*.6,dy:(rand(id,53)-.3)*.5,
    dz:(rand(id,57)-.5)*width,size:(3.2+2.4*rand(id,61))*(1-Math.abs(s)*.55)};
  });
  return {x:(i-1)*49,z:(rand(i,67)-.5)*38,y:16+5*rand(i,71),radius:length*1.15,lobes,cycle:0};
 });
 const mesh=new T.InstancedMesh(new T.SphereGeometry(1,14,9),new T.MeshLambertMaterial({
  transparent:true,depthWrite:false,color:0xffffff}),21);
 mesh.material.onBeforeCompile=shader=>{
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
   diffuseColor.a*=smoothstep(.08,.95,dot(normal,normalize(vViewPosition)));
   #include <opaque_fragment>`);
 };
 mesh.frustumCulled=false;mesh.renderOrder=3;scene.add(mesh);
 const node=new T.Object3D();
 return (dt:number,wind:Wind,cover:number,light:number,eye:T.Vector3)=>{
  let n=0;
  for(const [i,c] of clouds.entries()){
   const step=(.18+.55*wind.at(c.x,c.z))*dt;
   c.x+=wind.x*step;c.z+=wind.z*step;
   if(c.x*wind.x+c.z*wind.z>78||Math.hypot(c.x,c.z)>92){
    const offset=(rand(c.cycle++,83+i)-.5)*72;
    c.x=-78*wind.x-wind.z*offset;c.z=-78*wind.z+wind.x*offset;
   }
   const edge=1-smooth((Math.hypot(c.x,c.z)-62)/16);
   banks[i].set(c.x,c.z,c.radius*1.6,edge*(.09+cover*.19));
   const fade=edge*smooth((eye.distanceTo(node.position.set(c.x,c.y,c.z))-4)/10);
   for(const p of c.lobes){
    node.position.set(c.x+p.dx*wind.x-p.dz*wind.z,c.y+p.dy,c.z+p.dx*wind.z+p.dz*wind.x);
    node.scale.set(1,.7,1).multiplyScalar(p.size*fade*.72);
    node.updateMatrix();mesh.setMatrixAt(n++,node.matrix);
   }
  }
  mesh.count=n;mesh.instanceMatrix.needsUpdate=true;
  mesh.material.opacity=(.45+.55*light)*(.14+cover*.24)*(eye.y<12?1.75:1);
 };
}
