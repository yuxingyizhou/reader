// Jiangnan festival.mjs / modeling.py, MIT (see public/atlas/jiangnan-LICENSE.txt).
import * as T from 'three';
import {block,place} from './models';
import type {Palette} from './surfaces';

function patch(cols:number,rows:number,point:(u:number,v:number)=>number[]){
 const g=new T.PlaneGeometry(1,1,cols,rows);
 for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
  const [x,y,z]=point(i/cols,j/rows);
  g.attributes.position.setXYZ(j*(cols+1)+i,x,y,z);
 }
 g.computeVertexNormals();return g;
}
function lantern(root:T.Group,m:Palette,x:number,y:number,z:number,r:number){
 const lamp=place(root,new T.SphereGeometry(r,12,8),m.silk,x,y,z);
 lamp.scale.y=1.22;
 for(const side of [-1,1])place(root,new T.CylinderGeometry(r*.58,r*.58,.014,10),m.gold,x,y+side*r*1.1,z);
 block(root,m.red,x,y-1.62*r,z,.014,.05,.014);
}
export function canalBoat(m:Palette,flower:boolean){
 const root=new T.Group();
 const length=.76*(flower?1.92:1.4),beam=.24*(flower?2.1:1.42);
 const sheer=(u:number)=>.085+.06*u**4+.02*(1-u)**4;
 const half=(u:number)=>beam*.5*(u<.42?1-.3*(1-u/.42)**2:1-((u-.42)/.58)**2);
 for(const side of [-1,1]){
  const panel=(lo:number,hi:number)=>patch(18,4,(s,v)=>{
   const h=lo+(hi-lo)*v,u=side>0?s:1-s;
   return [side*half(u)*Math.pow(h,.38),-.05+(sheer(u)+.05)*h,length*(u-.5)+(1-h)*(.14-.54*u)*.135];
  });
  place(root,panel(0,.8),m.wood);
  place(root,panel(.8,.9),m.gold);
  place(root,panel(.9,1),m.red);
 }
 place(root,patch(18,1,(u,v)=>[(1-2*v)*half(u),sheer(u)-.003,length*(u-.5)]),m.wood);
 block(root,m.wood,0,.033,-length*.5+.01,beam*.69,.14,.022);
 const z=length*.35;
 block(root,m.wood,-.11,.259,z,.021,.436,.036);
 block(root,m.wood,-.045,.47,z,.16,.026,.031);
 lantern(root,m,0,.351,z,.066);
 if(!flower){
  for(const u of [.085,.36,.62])block(root,m.gold,0,sheer(u),length*(u-.5),half(u)*1.8,.015,.075);
  const arch=(a:number,b:number)=>patch(8,6,(v,s)=>{
   const u=b-(b-a)*s;
   return [Math.cos(v*Math.PI)*(half(u)-.007),sheer(u)+.012+Math.sin(v*Math.PI)*.14,length*(u-.5)];
  });
  place(root,arch(.28,.72),m.ink);
  for(const u of [.28,.50,.72])place(root,arch(u-.008,u+.008).translate(0,.004,0),m.wood);
  return root;
 }
 block(root,m.wood,0,.072,0,.426,.04,.88);
 for(const sign of [-1,1]){
  const x=sign*.2;
  block(root,m.red,x,.106,0,.044,.045,.82);
  for(const z of [-.36,.36])block(root,m.red,x,.286,z,.048,.388,.044);
  block(root,m.wood,0,.475,.355*sign,.48,.03,.05);
  block(root,m.gold,x,.19,0,.023,.018,.70);
  for(let j=-4;j<=4;j++)block(root,m.wood,x,.15,j*.072,.014,.08,.014);
  lantern(root,m,.255*sign,.32,sign*.14,.054);
  block(root,m.gold,.255*sign,.43,sign*.14,.009,.12,.009);
 }
 block(root,m.wood,0,.65,0,.04,.038,.87);
 for(let i=0;i<10;i++){
  const roof=patch(1,8,(u,v)=>{
   const along=2*(i+u)/10-1,slope=Math.abs(2*v-1);
   return [(.5-v)*.58,.49+.16*(1-slope)**1.26+.055*Math.max(0,(Math.abs(along)-.73)/.27)*slope,.41*along];
  });
  place(root,roof,m.ink);
  for(const sign of [-1,1]){
   const x=.29*sign,along=i/5-1;
   const y=.49+.055*Math.max(0,(Math.abs(along)-.73)/.27);
   block(root,m.slate,x,y,along*.41,.024,.022,.081);
  }
 }
 return root;
}

// Coastal junk. The three battened sails are cut individually around the masts.
export function junk(m:Palette,flagship=false){
 const root=new T.Group();
 const beam=(u:number)=>1.15*(1-.45*(1-u)**5-.93*u**4);
 const edge=(u:number)=>.63+.46*(1-u)**5+.43*u**6;
 const wood=flagship?m.red:m.wood;
 for(const side of [-1,1]){
  for(const [a,b,mat] of [[0,.59,m.ink],[.59,.83,wood],[.83,.89,m.gold],[.89,1,m.wood]] as const){
   place(root,patch(28,4,(v,h)=>{
    const u=side>0?v:1-v,k=a+(b-a)*h;
    return [side*beam(u)*k**.38,-.35+k*(edge(u)+.35),(u-.5)*(5.6+.8*k)];
   }),mat);
  }
  for(let j=0;j<18;j++){
   const u=j/18,v=(j+1)/18;
   const x=side*beam(u),z=(u-.5)*6.4;
   block(root,m.wood,x,edge(u)+.105,z,.043,.21,.043);
   const dx=side*(beam(v)-beam(u)),dy=edge(v)-edge(u),dz=6.4/18;
   const bar=block(root,m.gold,x+dx/2,edge(u)+.21+dy/2,z+dz/2,.043,.042,Math.hypot(dx,dy,dz));
   bar.rotation.set(-Math.atan2(dy,Math.hypot(dx,dz)),Math.atan2(dx,dz),0,'YXZ');
  }
 }
 place(root,patch(28,1,(u,v)=>[(1-2*v)*beam(u),edge(u),6.4*(u-.5)]),m.wood);
 block(root,wood,0,.48,-3.09,1.21,1.19,.22);
 block(root,m.wood,0,.54,3.14,.15,1.02,.12);
 block(root,wood,0,1.13,-2.12,1.34,.75,1.33);
 for(const side of [-1,1])for(let j=-2;j<=2;j++){
  block(root,m.window,.68*side,1.22,-2.12+j*.24,.02,.31,.18);
 }
 for(const side of [-1,1]){
  block(root,m.ink,side*.4,1.56,-2.12,.89,.093,1.65).rotation.z=-.26*side;
  lantern(root,m,side*.74,1.27,-1.35,.12);
 }
 for(const [z,h,w] of [[-1.25,3.45,1.45],[.12,4.76,2.72],[2.04,3.27,1.85]]){
  place(root,new T.CylinderGeometry(.034,.069,h,8),m.wood,0,h/2+.53,z);
  // Shrouds anchor the mast to the gunwales.
  for(const side of [-1,1]){
   const rope=new T.LineCurve3(new T.Vector3(side*beam(z/6.4+.5),.79,z-.29),new T.Vector3(0,h+.27,z));
   place(root,new T.TubeGeometry(rope,1,.014,4),m.wood);
  }
  const rig=new T.Group();root.add(rig);rig.position.set(0,1.04,z);rig.rotation.y=-.7;
  const point=(u:number,v:number)=>[(u-.34)*w*(1-.31*v),v*(h-.75)+u*(.13+.39*v),.085+.28*Math.sin(u*Math.PI)*(1-.45*v)];
  const cloth=patch(12,12,(u,v)=>point(u,1-v));
  const fabric=flagship?m.sail:m.tile;
  fabric.side=T.DoubleSide;
  place(rig,cloth,fabric);
  for(let i=0;i<=6;i++)place(rig,patch(12,1,(u,v)=>point(u,i/6-v*.012)).translate(0,0,.012),m.wood);
  if(z===.12){
   block(root,m.red,0,h+.31,z-.39,.032,.32,.78);
   place(root,new T.SphereGeometry(.085,8,6),m.gold,0,h+.55,z);
  }
 }
 return root;
}
