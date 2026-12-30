import * as T from 'three';
import {block,group,place} from './models';
import {roofDome} from './landmarks';
import {random,tau,type Palette} from './surfaces';

// The slabs, curved mullions and parapets all use the same footprint.
function perimeter(w:number,d:number,r:number){
 const path=new T.Shape(),x=w/2,z=d/2;
 path.moveTo(x-r,z);
 path.lineTo(r-x,z);path.absarc(r-x,z-r,r,Math.PI/2,Math.PI,false);
 path.lineTo(-x,r-z);path.absarc(r-x,r-z,r,Math.PI,1.5*Math.PI,false);
 path.lineTo(x-r,-z);path.absarc(x-r,r-z,r,1.5*Math.PI,tau,false);
 path.lineTo(x,z-r);path.absarc(x-r,z-r,r,0,Math.PI/2,false);
 return path;
}

function slab(p:T.Group,mat:T.Material,y:number,w:number,d:number,h:number,r:number){
 const geo=new T.ExtrudeGeometry(perimeter(w,d,r),{depth:h,bevelEnabled:false,curveSegments:8});
 place(p,geo,mat,0,y,0).rotation.x=-Math.PI/2;
}

function beam(p:T.Group,mat:T.Material,a:T.Vector3,b:T.Vector3,w:number,h=w){
 const mid=a.clone().lerp(b,.5);
 const part=block(p,mat,mid.x,mid.y,mid.z,w,h,a.distanceTo(b)+.003);
 part.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),b.clone().sub(a).normalize());
}

function wing(p:T.Group,m:Palette,glass:T.Material,trim:T.Material,w:number,d:number,r:number,h:number){
 slab(p,m.wall,0,w+.16,d+.16,.082,r+.08);
 slab(p,glass,.08,w,d,h,r);
 slab(p,m.ink,h+.066,w+.052,d+.052,.038,r+.026);
 slab(p,m.wall,h+.098,w+.18,d+.18,.104,r+.09);
 slab(p,trim,h+.201,w+.062,d+.062,.012,r+.031);
 const loop=perimeter(w+.015,d+.015,r+.008);
 const count=Math.ceil(loop.getLength()/.226);
 for(const q of loop.getSpacedPoints(count).slice(0,-1)){
  block(p,trim,q.x,h*.5+.082,-q.y,.026,h,.026);
 }
 // Occupied interior, visible through the clear lower band of the facade.
 block(p,m.wood,0,h*.49+.08,-.16,w*.69,h*.98,d*.34);
 for(let i=-4;i<=4;i++){
  block(p,m.window,i*w*.074,h*.54+.08,-.15+d*.17,w*.067,h*.72,.024);
  for(let j=1;j<4;j++)block(p,m.wood,i*w*.074,h*(.18+j*.18)+.08,-.123+d*.17,w*.069,.019,.06);
 }
 for(let j=-2;j<=2;j++){
  const x=j*w*.156;
  block(p,m.wood,x,.285,d*.29,w*.122,.035,.165);
  for(const side of [-1,1])block(p,trim,x+side*w*.049,.184,d*.29,.023,.204,.092);
  block(p,m.window,x,h*.8,d*.32,.177,.055,.087);
  block(p,trim,x,h*.925+.046,d*.32,.012,h*.15+.09,.012);
  for(let k=0;k<4;k++)block(p,k%2?m.ink:m.rock,x-.049+k*.029,.346,d*.29,.023,.089,.055);
 }
}

function conservatory(p:T.Group,m:Palette,glass:T.Material,white:T.Material){
 block(p,m.rock,0,-.087,0,1.12,.208,1.21);
 block(p,m.wall,0,.049,0,1.08,.09,1.19);
 const roof=[[-.5,.09],[-.5,.624],[-.413,.775],[0,.962],[.413,.775],[.5,.624],[.5,.09]];
 const v=(i:number,z:number)=>new T.Vector3(roof[i][0],roof[i][1],z);
 for(let i=0;i<roof.length;i++){
  beam(p,white,v(i,-.56),v(i,.56),.023);
  if(!i)continue;
  const a=v(i-1,0),b=v(i,0),c=a.clone().lerp(b,.5);
  block(p,glass,c.x,c.y,0,a.distanceTo(b),.008,1.12).rotation.z=Math.atan2(b.y-a.y,b.x-a.x);
  for(let j=-3;j<=3;j++)beam(p,white,v(i-1,j*.1867),v(i,j*.1867),.018);
 }
 for(const z of [-.56,.56]){
  const face=new T.Shape(roof.map(([x,y])=>new T.Vector2(x,y)));
  place(p,new T.ShapeGeometry(face),glass,0,0,z);
  for(let i=-2;i<=2;i++){
   const h=.861-.088*Math.abs(i);
   block(p,white,i*.17,.092+h/2,z,.018,h,.018);
  }
  block(p,white,0,.612,z,1,.023,.027);
 }
 for(const s of [-1,1]){
  block(p,m.wood,s*.307,.263,0,.25,.038,.99);
  for(let i=-2;i<=2;i++){
   const z=i*.186;
   place(p,new T.CylinderGeometry(.08,.06,.123,9),m.tile,s*.307,.334,z);
   for(let k=0;k<5;k++){
    const a=k*tau/5;
    const leaf=place(p,new T.OctahedronGeometry(.119),m.trees[k%3],s*.307+.06*Math.cos(a),.47+.031*i,z+.06*Math.sin(a));
    leaf.scale.set(.42,1.39,.48);leaf.rotation.set(.66*Math.sin(a),0,-.66*Math.cos(a));
   }
  }
 }
 block(p,m.wall,0,.03,.68,.53,.062,.18);
}

function pier(p:T.Group,m:Palette){
 // Side pontoon leaves the passenger berth at x=1.12 clear.
 for(let i=0;i<16;i++)block(p,m.wood,1.44+i*.078,.171,2.344,.076,.056,.544);
 for(const sign of [-1,1]){
  for(let i=0;i<5;i++){
   const x=1.497+i*.268,z=2.344+sign*.254;
   block(p,m.wood,x,.081,z,.043,.666,.043);
   block(p,m.gold,x,.416,z,.057,.025,.057);
  }
  for(const y of [.29,.392])block(p,m.wood,2.04,y,2.344+sign*.254,1.12,.021,.024);
 }
 const ring=place(p,new T.TorusGeometry(.085,.017,7,28),m.silk,2.398,.299,2.634);
 for(let i=0;i<4;i++){
  const a=i*Math.PI/2;
  block(p,m.sail,ring.position.x+.085*Math.sin(a),.299+.085*Math.cos(a),2.634,.036,.036,.039);
 }
 const scope=group(p,2.23,.205,2.34);
 for(let i=0;i<3;i++)beam(scope,m.wood,new T.Vector3(.12*Math.cos(i*tau/3),0,.12*Math.sin(i*tau/3)),new T.Vector3(0,.28,0),.023);
 const tube=group(scope,0,.294,0);tube.rotation.z=-1.29;
 place(tube,new T.CylinderGeometry(.042,.029,.331,14),m.gold);
 place(tube,new T.CylinderGeometry(.051,.051,.044,14),m.ink,0,.17,0);
 place(tube,new T.CylinderGeometry(.028,.028,.05,14),m.ink,0,-.174,0);
}

export function campus(root:T.Group,detail:T.Group,m:Palette,low:boolean,scene:T.Group,batch:(g:T.Group)=>void,middle:T.Group){
 const white=new T.MeshStandardMaterial({color:0xfff8e8,roughness:.52,side:T.DoubleSide});
 const trim=new T.MeshStandardMaterial({color:0x63584a,metalness:.34,roughness:.45});
 const glass=new T.MeshStandardMaterial({color:0x44878c,transparent:true,opacity:.39,roughness:.16,metalness:.18,depthWrite:false,side:T.DoubleSide});
 const hall=group(root,.34,.43,-.5);
 wing(hall,m,glass,trim,3.78,1.62,.596,.75);
 const upper=group(hall,-.246,.962,-.218);
 wing(upper,m,glass,trim,2.43,.954,.233,.435);
 // Limestone parapets, terrace planting and a single optical turret.
 const tower=group(hall,1.216,.948,-.04);
 for(const [y,r,h,mat] of [[.316,.506,.63,m.wall],[.66,.544,.072,m.wall],[.706,.497,.032,trim]] as const)
  place(tower,new T.CylinderGeometry(r,r,h,48),mat,0,y,0);
 for(let i=0;i<22;i++){
  const bay=group(tower,0,0,0);bay.rotation.y=tau*i/22;
  block(bay,i%5<3?m.window:m.rock,0,.316,.506,.107,.44,.013);
 }
 const dome=new T.Group();
 roofDome(dome,m,white);
 batch(dome);
 dome.position.set(1.556,2.083,-.54);
 dome.scale.setScalar(.65);
 scene.add(dome);
 for(const j of [-2,-1,1,2]){
  const bench=group(detail,.34+j*3.78*.156,.733,-.03);
  const chair=group(middle,.34+j*3.78*.156,.512,.113);
  block(chair,trim,0,.127,0,.166,.025,.114);
  block(chair,m.wood,0,.203,.059,.16,.144,.019);
  for(const side of [-1,1])block(chair,trim,side*.065,.064,0,.017,.133,.092);
  block(bench,trim,.126,.012,0,.142,.024,.09);
  for(let i=0;i<3;i++){
   place(bench,new T.CylinderGeometry(.012,.012,.086,8),i===1?m.slate:glass,.08+i*.043,.068,0);
   place(bench,new T.CylinderGeometry(.014,.014,.012,8),m.ink,.08+i*.043,.116,0);
  }
  block(bench,white,-.136,.011,.035,.114,.014,.074);
 }
 for(const [g,w,d,r] of [[hall,3.86,1.7,.63],[upper,2.51,1.034,.266]] as const){
  const edge=perimeter(w,d,r).getPoints(7),y=g===hall?1.025:.699;
  for(let j=1;j<edge.length;j++){
   const a=edge[j-1],b=edge[j];
   beam(g,m.wall,new T.Vector3(a.x,y,-a.y),new T.Vector3(b.x,y,-b.y),.056,.13);
  }
 }
 // Roof garden with a skylight, benches and perimeter planting.
 for(let i=-3;i<=3;i++){
  block(upper,glass,i*.158,.688,-.021,.15,.044,.46);
  block(upper,trim,i*.158+.078,.702,-.021,.013,.027,.49);
 }
 for(const s of [-1,1]){
  block(upper,trim,0,.698,s*.24-.021,1.126,.032,.023);
  block(upper,m.rock,s*.81,.693,0,.252,.108,.591);
  for(let j=-2;j<=2;j++)place(upper,new T.DodecahedronGeometry(.11),m.trees[j%2?1:2],s*.81,.779,j*.102).scale.y=.68;
 }
 for(let i=-3;i<=3;i++){
  const x=i*.144;
  block(hall,m.wood,x,.42,.842,.022,.688,.043);
 }
 block(hall,m.wall,0,.738,.922,.951,.064,.317);
 for(let j=0;j<3;j++)block(hall,m.wall,0,.07-j*.03,.894+j*.083,.85+.06*j,.053,.107);
 conservatory(group(root,-1.58,.432,.98),m,glass,white);
 pier(root,m);
 // Ocean radar on the east terrace.
 const radar=group(root,2.835,.423,.17);
 place(radar,new T.CylinderGeometry(.413,.446,.386,32),m.rock,0,-.145,0);
 place(radar,new T.CylinderGeometry(.125,.18,.426,16),white,0,.237,0);
 const dish=group(radar,0,.594,0);
 dish.rotation.set(.44,0,-.38);
 place(dish,new T.SphereGeometry(.496,28,9,0,tau,2.32,Math.PI-2.32),white,0,.364,0);
 for(let i=0;i<3;i++){
  const angle=i*tau/3;
  beam(dish,trim,new T.Vector3(.352*Math.cos(angle),.029,.352*Math.sin(angle)),new T.Vector3(0,.31,0),.013);
 }
 place(dish,new T.CylinderGeometry(.041,.041,.09,12),m.ink,0,.312,0);
 // The instrument lab shares the radar access path.
 const lab=group(root,2.886,.433,-.938);
 block(lab,m.rock,0,-.128,0,1.032,.264,.784);
 wing(lab,m,glass,trim,.973,.712,.108,.348);
 for(let j=0;j<4;j++){
  const panel=group(middle,2.56+j*.212,1.075,-.937);
  panel.rotation.x=.26;
  block(panel,trim,0,0,0,.205,.028,.51);
  for(let k=0;k<5;k++)block(panel,m.slate,0,.016,k*.098-.196,.192,.012,.089);
  block(lab,trim,-.326+j*.212,.592,0,.042,.10,.06);
 }
 for(let j=0;j<6;j++)block(root,m.rock,2.232+.112*j,.428,-.388,.108,.026,.205);
 // Low seating at the fork and staggered garden lights.
 for(const x of [-1.21,-1.02])block(root,m.rock,x,.491,.75,.057,.15,.156);
 for(const z of [.68,.746,.812])block(root,m.wood,-1.114,.575,z,.454,.031,.054);
 for(const [x,z] of [[-.284,1.521],[.828,1.027],[.753,1.643],[1.395,1.797],[-1.24,2.057]]){
  block(root,trim,x,.502,z,.043,.214,.043);
  block(root,m.window,x,.627,z,.057,.06,.057);
  block(root,trim,x,.665,z,.074,.02,.074);
 }
 const rng=random(831);
 function garden(p:T.Group,x:number,y:number,z:number,r:number){
  place(p,new T.DodecahedronGeometry(r),m.trees[1],x,y,z).scale.y=.72;
  if(!low)for(let j=0;j<5;j++){
   place(detail,new T.IcosahedronGeometry(r*.245),j%2?m.blossoms[1]:m.sand,x+r*(rng()-.5),y+.61*r,z+r*(rng()-.5));
  }
 }
 for(let i=0;i<15;i++){
  const x=-.97+i*.17;
  garden(root,x,1.497,.145,.125);
  if(i%3===0)for(let j=0;j<2+i%4;j++)place(root,new T.DodecahedronGeometry(.061),m.trees[1],x+.039*Math.sin(i+j),1.489-j*.072,.445);
 }
 for(const [x,z,r] of [[-2.25,.55,.209],[-.739,.669,.091],[-.59,.57,.128],[1.46,.776,.211],[1.751,.68,.204],[.448,1.59,.127],[-.22,1.84,.163],[1.59,1.51,.169]]){
  for(let j=-1;j<=1;j++)garden(root,x+j*r*1.32,.483,z+rng()*.12,r);
 }
 for(const [x,z,k] of [[-2.19,-.088,.87],[2.134,.846,.63],[-.895,.517,.467]]){
  const tree=group(root,x,.377,z,k);
  beam(tree,m.wood,new T.Vector3(0,0,0),new T.Vector3(.154,.534,.015),.099);
  for(let i=0;i<7;i++){
   const a=i*2.4,dx=.32*Math.cos(a),dz=.292*Math.sin(a),y=.783+rng()*.289;
   beam(tree,m.wood,new T.Vector3(.132,.481,.018),new T.Vector3(dx,y,dz),.051);
   place(tree,new T.DodecahedronGeometry(.266),m.trees[i%3],dx,y,dz).scale.y=.66;
   for(let j=0;j<4;j++){
    const t=j*2.4+i;
    const tuft=place(tree,new T.DodecahedronGeometry(.14+rng()*.062),m.trees[1+(i+j)%2],dx+Math.cos(t)*.189,y+.065*rng(),dz+Math.sin(t)*.188);
    tuft.scale.y=.74;
   }
  }
 }
 return (seconds:number)=>{dome.rotation.y=.84*Math.sin(seconds*.088);};
}
