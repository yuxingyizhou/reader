import * as T from 'three';
import {tau,type Palette} from './surfaces';

export function place(parent:T.Object3D,shape:T.BufferGeometry,material:T.Material,x=0,y=0,z=0){
 const mesh=new T.Mesh(shape,material);
 mesh.position.set(x,y,z);parent.add(mesh);
 mesh.castShadow=mesh.receiveShadow=true;
 return mesh;
}
export function group(parent:T.Object3D,x:number,y:number,z:number,scale=1){
 const root=new T.Group();root.position.set(x,y,z);root.scale.setScalar(scale);parent.add(root);return root;
}
export function block(root:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
 return place(root,new T.BoxGeometry(w,h,d),m,x,y,z);
}
function round(root:T.Object3D,m:T.Material,y:number,top:number,bottom:number,h:number,n=18){
 return place(root,new T.CylinderGeometry(top,bottom,h,n),m,0,y,0);
}
function ridge(root:T.Group,m:Palette,y:number,w:number,d:number,blue=false){
 for(const side of [-1,1]){
  const roof=block(root,blue?m.slate:m.tile,side*w*.25,y,0,w*.60,.056,d);
  roof.rotation.z=-side*.54;
 }
 block(root,m.wood,0,y+w*.15,0,.07,.07,d+.04);
}
export function cottage(root:T.Group,m:Palette,blue:boolean){
 block(root,m.wall,0,.17,0,.54,.74,.65);
 block(root,m.rock,0,.025,0,.59,.15,.7);
 for(const z of [-.325,.325]){
  const shape=new T.Shape();
  shape.moveTo(-.27,.53);shape.lineTo(0,.71);shape.lineTo(.27,.53);
  const g=new T.ShapeGeometry(shape);if(z>0)g.rotateY(Math.PI);
  place(root,g,m.wall,0,0,z);
  block(root,m.wood,0,.23,z,.14,.34,.04);
  for(const x of [-.17,.17])block(root,m.window,x,.35,z,.09,.14,.035);
 }
 for(const x of [-.273,.273])for(const z of [-.17,.12]){
  block(root,m.window,x,.345,z,.016,.15,.13);
  block(root,m.wood,x,.26,z,.055,.025,.18);
 }
 ridge(root,m,.602,.68,.8,blue);
 block(root,m.wall,.17,.76,-.18,.09,.3,.11);
 block(root,m.tile,.17,.92,-.18,.13,.06,.15);
}
export function arch(root:T.Group,m:Palette,railings=true){
 const s=new T.Shape();
 s.moveTo(-.83,-.38);s.lineTo(-.83,.48);s.lineTo(.83,.48);s.lineTo(.83,-.38);
 s.lineTo(.49,-.38);s.lineTo(.49,-.08);s.bezierCurveTo(.47,.56,-.47,.56,-.49,-.08);s.lineTo(-.49,-.38);
 place(root,new T.ExtrudeGeometry(s,{depth:.44,bevelSize:.015,bevelThickness:.018,bevelSegments:2}),m.wall,0,0,-.22);
 if(railings)for(const z of [-.22,.22]){
  for(let i=-4;i<=4;i++)block(root,m.wood,i*.195,.6,z,.04,.22,.04);
  block(root,m.wood,0,.7,z,1.72,.045,.05);
 }
}
export function landmark(root:T.Group,m:Palette,style:number,wheels:T.Group[]){
 round(root,m.rock,-.1,.78,.85,.44,10);
 if(style===0){
  arch(root,m,false);
  for(const x of [-.65,.65]){
   const tower=group(root,x,0,0);
   block(tower,m.wall,0,.55,0,.53,1.25,.62);
   for(let j=0;j<3;j++)block(tower,m.rock,0,.22+j*.17,0,.56,.034,.64);
   block(tower,m.wood,0,1.06,0,.67,.08,.73);
   for(const side of [-1,1])for(const dx of [-.1,.1])block(tower,m.window,dx,.83,side*.312,.065,.25,.024);
   for(let j=0;j<2;j++)round(tower,m.slate,1.28+j*.24,.1,.65-j*.09,.34,4).rotation.y=Math.PI/4;
   round(tower,m.gold,1.79,0,.065,.28);
  }
  block(root,m.tile,0,.96,0,.86,.18,.43);
  for(let j=-2;j<=2;j++)block(root,m.wall,j*.17,1.1,0,.1,.14,.4);
 }else if(style===1){
  round(root,m.wall,.69,.34,.54,1.36);
  round(root,m.wood,1.35,.45,.45,.13);
  round(root,m.tile,1.65,.05,.48,.56);
  for(let j=0;j<5;j++)round(root,m.tile,1.39+j*.1,.46-j*.075,.496-j*.075,.034);
  for(let j=0;j<9;j++){
   const rail=group(root,0,0,0);rail.rotation.y=j*tau/9;
   block(rail,m.wood,0,.66,.54,.037,.22,.037);
   block(rail,m.wood,0,.75,.54,.4,.03,.03);
  }
  round(root,m.wood,.55,.58,.58,.054);
  block(root,m.wood,0,.27,.51,.21,.43,.05);
  for(let i=0;i<8;i++){
   const rim=group(root,0,0,0);rim.rotation.y=tau*i/8;
   block(rim,m.window,0,.83,.424,.12,.21,.04);
  }
  const hub=group(root,0,1.31,.6);wheels.push(hub);
  for(let i=0;i<4;i++){
   const wing=group(hub,0,0,0);wing.rotation.z=i*tau/4;
   block(wing,m.wood,0,.55,0,.055,1.1,.06);
   block(wing,m.sail,.125,.69,0,.205,.75,.026);
   for(let k=0;k<6;k++)block(wing,m.wood,.114,.34+k*.145,.02,.23,.018,.02);
  }
  place(hub,new T.SphereGeometry(.106),m.gold);
 }else if(style===2){
  for(let i=0;i<3;i++)block(root,m.wall,0,.065+i*.1,0,1.98-i*.14,.12,1.4-i*.12);
  for(let i=-2;i<=2;i++)for(const z of [-.42,.42]){
   const col=group(root,i*.35,0,z);
   round(col,m.wall,.78,.077,.097,.91,12);
   for(const y of [.37,1.2])round(col,m.wall,y,.126,.126,.115);
  }
  block(root,m.wall,0,1.33,0,1.81,.16,1.22);
  for(const side of [-1,1]){
   block(root,m.gold,0,1.39,side*.615,1.85,.027,.023);
   for(let j=-7;j<=7;j++)block(root,m.rock,j*.119,1.312,side*.613,.05,.073,.026);
  }
  const roof=group(root,0,0,0);roof.rotation.y=Math.PI/2;
  ridge(roof,m,1.54,1.46,1.98);
  for(let j=0;j<4;j++)for(let i=-6;i<=6;i++){
   if(i<=-5)continue;
   const a=i*.21,r=.57+j*.16;
   block(root,m.wall,r*Math.sin(a),.015+j*.07,1.05+r*Math.cos(a),.11+r*.15,.15,.18).rotation.y=a;
  }
 }else if(style===3){
  for(const x of [-.34,.34])for(const z of [-.34,.34])block(root,m.wood,x,.74,z,.08,1.6,.08);
  block(root,m.wood,0,1,0,1,.1,1);
  for(let i=0;i<4;i++){
   const rail=group(root,0,1,0);rail.rotation.y=i*tau/4;
   block(rail,m.wood,0,.28,.46,1,.06,.06);
   for(let j=-2;j<=2;j++)block(rail,m.wood,j*.18,.15,.46,.03,.3,.035);
  }
  for(const x of [-.34,.34]){
   block(root,m.wood,x,1.57,0,.094,.085,.98);
   block(root,m.wood,0,1.57,x,.98,.085,.094);
   round(group(root,x,1.418,-.343),m.silk,0,.068,.068,.193,10);
  }
  for(let k=0;k<5;k++)round(root,k===0?m.ink:m.slate,1.622+k*.105,.69-k*.144,.91-k*.155,.128,4).rotation.y=Math.PI/4;
 }else{
  round(root,m.wall,.55,.69,.77,1.06,24);
  for(const y of [.18,1.07])round(root,m.gold,y,.8,.8,.07,24);
  for(let i=0;i<14;i++){
   const wing=group(root,0,0,0);wing.rotation.y=tau*i/14;
   block(wing,m.window,0,.63,.72,.155,.49,.045);
  }
  place(root,new T.SphereGeometry(.71,28,14,0,tau,0,Math.PI/2),m.slate,0,1.12,0);
  const scope=group(root,0,1.41,0);scope.rotation.z=-.82;
  round(scope,m.gold,.66,.135,.106,.86);
  round(scope,m.window,1.1,.155,.155,.09);
  for(let i=0;i<6;i++)place(root,new T.TorusGeometry(.716,.013,5,28,Math.PI),m.gold,0,1.12,0).rotation.y=i*Math.PI/6;
 }
}
