import * as T from 'three';

import type {Period,Weather} from './conditions';
// Scale Jiangnan's 270/60/105/45 phases to the atlas's 30-minute day.
export function solarTime(t:number,period:Period='auto'){
 const phase=(t%1800)/3.75;
 if(period!=='auto')return {day:0,dusk:450,night:900,dawn:1350}[period];
 // Noon is the origin. Interpolate through the centres of twilight.
 const keys=[[0,0],[135,350],[165,450],[195,550],[247.5,900],[300,1250],[322.5,1350],[345,1450],[480,1800]];
 const i=keys.findIndex(([s])=>s>phase);
 const [start,a]=keys[i-1], [end,b]=keys[i];
 return T.MathUtils.lerp(a,b,(phase-start)/(end-start));
}

import {weatherTarget,lightning,windField} from './weather';

export function atmosphere(scene:T.Scene,low:boolean){
 const size=low?950:2900;
 const geometry=new T.BufferGeometry();
 const positions=new Float32Array(size*3);
 for(let i=0;i<positions.length;i++)positions[i]=Math.random();
 geometry.setAttribute('position',new T.BufferAttribute(positions,3));
 const u={drift:{value:0},seconds:{value:0},snow:{value:0},rain:{value:0},width:{value:1}};
 // Project precipitation across the camera frustum, behind the DOM labels.
 const material=new T.ShaderMaterial({
  transparent:true,depthTest:false,depthWrite:false,uniforms:u,
  vertexShader:`
   uniform float drift,seconds,snow,rain,width;
   varying float alpha;
   void main(){
    float f=position.z;

    float y=fract(position.y-seconds*(.65+.75*f)*mix(.76,.095,snow));
    float x=fract(position.x+drift+.018*snow*sin(seconds+f*37.));
    gl_Position=vec4(x*2.-1.,y*2.-1.,0.,1.);
    gl_PointSize=clamp(width/1100.,.8,1.6)*mix(6.+6.*rain,3.,snow)*(.55+f);
    alpha=(.18+.45*f)*smoothstep(f*.7,f*.7+.3,max(rain,snow));
   }`,
  fragmentShader:`
   varying float alpha; uniform float snow,rain;
   void main(){
    vec2 p=gl_PointCoord-.5;
    p.x=(p.x+p.y*.23*rain)*mix(8.,1.,snow);
    gl_FragColor=vec4(.89,.96,1.,alpha*(1.-smoothstep(.15,.5,length(p))));
   }`
 });
 const drops=new T.Points(geometry,material);
 drops.frustumCulled=false;drops.renderOrder=999;scene.add(drops);
 const air=[0,0,0,0,0];
 let wet=0,frost=0,previous:Weather|undefined;
 return (t:number,dt:number,mode:Weather,still:boolean,width:number,solar=t)=>{
  const target=weatherTarget(t,mode,solar);
  const snap=previous===undefined||(still&&previous!==mode);
  previous=mode;
  if(still)dt=0;
  const values=[target.cloud,target.rain,target.snow,target.fog,target.gust];
  values.forEach((v,i)=>{
   const step=mode==='auto'?dt/(i===3?36:18):dt*2;
   air[i]=snap?v:air[i]+T.MathUtils.clamp(v-air[i],-step,step);
  });
  const [cloud,rain,snow,fog,gust]=air;
  const before=frost;
  frost=snap&&still?Number(snow>.02):T.MathUtils.clamp(frost+dt*(snow>.02?snow/70:-(target.melt+2*rain)/110),0,1);
  const soak=rain+(frost<before?.3:0);
  wet=snap&&still?Number(rain>.02):T.MathUtils.clamp(wet+dt*(soak>.02?soak/25:-(1-.6*cloud)/140),0,1);
  const wind=windField(t,gust);
  u.drift.value+=dt*wind.x*wind.at(0,0)*.068;
  const flash=!still&&target.kind==='storm'?lightning(t,rain):0;
  drops.visible=rain+snow>.01;
  u.seconds.value=t;u.rain.value=rain;u.snow.value=snow;u.width.value=width;
  return {cloud,rain,snow,wet,frost,fog,wind,flash};
 };
}
