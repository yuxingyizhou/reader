import * as T from 'three';
import {block,group,place} from './models';
import type {Palette} from './surfaces';

type Point=[number,number];
export const bridgeZ=.83,riverX=-.32,span=.79,street=.444;
export const west=riverX-span,east=riverX+span;
// Cubic easing gives flat approaches at both ends of each change of grade.
export function literaryRise(z:number){
 return .19*T.MathUtils.smoothstep(-z,-.674,-.034)+.611*T.MathUtils.smoothstep(-z,1.6,2.8);
}
export function streetPlan(style:number){
 const left:Point=[west,bridgeZ],right:Point=[east,bridgeZ];
 const roads:[Point,Point][]=[];
 const paths:Point[][]=[];
 function route(...nodes:Point[]){
  paths.push(nodes);
  nodes.slice(1).forEach((b,i)=>roads.push([nodes[i],b]));
 }
 const homes:Point[]=style===1?
  [[-2.721,-.52],[-1.44,-.998],[-2.44,.643],[-1.68,1.46],[2.342,-.14],[2.04,1.286],[.97,-1.262]]:[];
 const quay:Point=[1.12,1.97];
 const square:Point=[-1.68,bridgeZ],court:Point=[1.12,bridgeZ];
 if(style===1){
  route([-.96,-.66],[-.824,-1.201],[-.769,-1.701],[-.49,-2.076],[0,-2.29],[0,-3.081]);
  route([.241,-.644],[.14,-1.293],[.235,-1.976],[0,-2.29]);
  route([-.49,-2.076],[-1.114,-2.366],[-1.238,-2.8]);
  route([.235,-1.976],[.957,-2.363],[1.238,-2.8]);
  route(left,[-1.44,.781],[-1.84,.664],[-2.04,.37]);
  route(left,[-.924,.36],[-.89,-.24],[-.96,-.66]);
  route([-.924,.36],[-1.36,.52],[-1.93,.31]);
  route(left,[-1.134,1.085],[-1.66,1.064]);
  route([-.769,-1.701],[-1.55,-1.65],[-2.42,-1.598]);
  route([.235,-1.976],[1.38,-1.83],[2.38,-1.598]);
  route(right,[.685,.61],[1.14,.53],[1.663,.58],[2.17,.277]);
  route(right,[.766,1.021],[1.244,1.233],[1.099,1.656],quay);
  route(right,[.274,.492],[.192,.02],[.241,-.644],[.469,-.836],homes[6]);
  route([-2.04,.37],[-2.071,-.04],homes[0]);
  route([-.96,-.66],[-1.173,-.786],homes[1]);
  route([-1.84,.664],homes[2]);
  route([-1.66,1.064],homes[3]);
  route([2.17,.277],homes[4]);
  route([1.244,1.233],[1.563,1.184],homes[5]);
 }else if(style===4){
  const fork:Point=[.57,1.1];
  const junction:Point=[-.51,1.29];
  route([.32,.45],right,fork,[.79,1.29],[1.07,1.54],[1.12,1.74],quay);
  route([1.07,1.54],[1.91,1.398],[2.535,1.125],[2.79,.391]);
  route(fork,junction,[-1.04,1.76],[-1.48,1.8],[-1.58,1.51]);
  route(junction,[-.89,1.2],left);
 }else if(style===0){
  route(left,[-2.43,bridgeZ],[-3.09,.821]);
  route(left,[west,-.82],[-2.42,-.82]);
  route([west,-.82],[west,-1.23]);
  route(right,[east,-.82],[.86,-.82]);
  route(right,court,[1.12,1.28],quay);
  route([1.12,1.28],[2,1.28],[2,.86]);
 }else{
 route(left,square,[-1.68,.21]);
 route(right,court,[1.12,.18]);
 if(style!==2)route(court,quay);
 if(style===2){
  route(right,[east,1.69],[.85,1.69]);
 }
 }
 const distance=(x:number,z:number)=>{
  let min=Infinity;
  for(const [[a,b],[c,d]] of roads){
   const dx=c-a,dz=d-b;
   const t=T.MathUtils.clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz),0,1);
   min=Math.min(min,(x-a-t*dx)**2+(z-b-t*dz)**2);
  }
  return Math.sqrt(min);
 };
 return {homes,roads,distance,quay,paths};
}

function bridge(root:T.Group,m:Palette){
 const h=(x:number)=>street+ .22*(1-(x/span)**2);
 const outline=new T.Shape();
 for(let i=0;i<=20;i++){
  const x=span*(i/10-1);
  if(!i)outline.moveTo(x,h(x));else outline.lineTo(x,h(x));
 }
 outline.lineTo(span,-.14).lineTo(.48,-.14).lineTo(.48,.03)
  .bezierCurveTo(.48,.72,-.48,.72,-.48,.03).lineTo(-.48,-.14).lineTo(-span,-.14);
 outline.closePath();
 place(root,new T.ExtrudeGeometry(outline,{depth:.39,bevelSize:.008,bevelThickness:.008,bevelSegments:1}),m.rock,0,0,-.195);
 for(const side of [-1,1]){
  const rail=m.wall;
  for(let j=-5;j<=5;j++){
   const x=j*span/5;
   block(root,rail,x,h(x)+.085,side*.19,.031,.17,.035);
   block(root,rail,x,h(x)+.18,side*.19,.047,.034,.047);
  }
  const curve=Array.from({length:21},(_,i)=>{
   const x=span*(i/10-1);
   return new T.Vector3(x,h(x)+.145,side*.19);
  });
  place(root,new T.TubeGeometry(new T.CatmullRomCurve3(curve),20,.017,6),m.wall);
  for(let i=0;i<17;i++){
   const a=Math.PI*(i+.5)/17;
   block(root,m.wall,.515*Math.cos(a),.03+.545*Math.sin(a),side*.201,.084,.075,.025).rotation.z=a-Math.PI/2;
  }
 }
 for(let i=0;i<18;i++){
  const x=span*((i+.5)/9-1);
  block(root,m.wall,x,h(x)+.013,0,span/9-.002,.018,.343).rotation.z=Math.atan(-.44*x/(span*span));
 }
}

export function streets(root:T.Group,m:Palette,style:number,plan:ReturnType<typeof streetPlan>){
 if(style===1)bridge(group(root,riverX,0,bridgeZ),m);
 if(style===4||style===1){
  // Sample both edges of each course along the curve so the seams meet at turns.
  plan.paths.forEach((path,layer)=>{
   const curve=new T.CatmullRomCurve3(path.map(([x,z])=>new T.Vector3(x,0,z)));
   const count=Math.ceil(curve.getLength()/.119);
   function edge(t:number,offset:number){
    const v=curve.getTangentAt(t);
    return curve.getPointAt(t).addScaledVector(new T.Vector3(-v.z,0,v.x),offset);
   }
   for(let j=0;j<count;j++){
    const t0=(j+.013)/count,t1=(j+.987)/count;
    const axis=j%2?.039:-.039;
    for(const [l,r] of [[-.14,axis-.002],[axis+.002,.14]]){
     const vertices=[edge(t0,l),edge(t1,l),edge(t1,r),edge(t0,r)];
     const tile=new T.Shape(vertices.map(v=>new T.Vector2(v.x,-v.z)));
     const geo=new T.ExtrudeGeometry(tile,{depth:.037,bevelEnabled:false});
     if(style===1){
      const p=geo.attributes.position;
      for(let k=0;k<p.count;k++)p.setZ(k,p.getZ(k)+literaryRise(-p.getY(k)));
      geo.computeVertexNormals();
     }
     place(root,geo,m.wall,0,street-.035-layer*.0005,0).rotation.x=-Math.PI/2;
    }
   }
  });
 }else{
 bridge(group(root,riverX,0,bridgeZ),m);
 if(style===0)bridge(group(root,riverX,0,-.82),m);
 for(const [[x,z],[a,b]] of plan.roads){
  const length=Math.hypot(a-x,b-z),count=Math.ceil(length/.138);
  const road=group(root,x,street,z);
  road.rotation.y=Math.atan2(a-x,b-z);
  block(road,m.rock,0,-.048,length/2,.265,.084,length+.05);
  for(let i=0;i<count;i++){
   block(road,m.wall,0,-.008,(i+.5)*length/count,.222,.018,length/count-.005);
  }
 }
 for(const x of [west,east]){
  block(root,m.rock,x,.395,bridgeZ,.39,.09,.401);
  block(root,m.wall,x,.442,bridgeZ,.36,.016,.363);
  for(const s of [-1,1]){
   const post=group(root,x,street,bridgeZ+s*.219);
   block(post,m.wood,0,.17,0,.032,.38,.032);
   block(post,m.window,0,.379,0,.088,.118,.088);
   block(post,m.ink,0,.451,0,.128,.025,.128);
  }
 }
 }
 if(style===2)return;
 dockAt(root,m,style,plan.quay);
}

// Berth on the seaward crosspiece. Navigation uses the same offsets as the mesh.
export function jetty(style:number,quay:Point){
 const scale=style===3?.74:1;
 const z=quay[1]-.16;
 return {x:quay[0],z,scale,end:z+(13*.093+.046)*scale};
}

export function dockAt(root:T.Group,m:Palette,style:number,quay:Point){
 const {x,z,scale}=jetty(style,quay);
 const dock=group(root,x,street,z);
 if(style===3)dock.scale.set(.62,1,scale);
 for(const side of [-1,1]){
  for(let j=1;j<7;j++){
   const y=-j*.036;
   block(dock,m.wood,side*.205,y+.134,j*.093,.029,.032,.106).rotation.x=.37;
  }
  const post=group(dock,side*.28,-.252,1.03);
  block(post,m.wood,0,.17,0,.044,.5,.044);
  block(post,m.window,0,.46,0,.087,.123,.087);
  block(post,m.ink,0,.538,0,.123,.036,.123);
  for(const z of [.69,.87,1.11]){
   block(dock,m.ink,side*.342,-.35,z,.069,.179,.059);
   block(dock,m.gold,side*.342,-.337,z,.071,.024,.061);
  }
 }
 for(let j=0;j<14;j++){
  if(style===0&&j<7)continue;
  const y=-Math.min(j,7)*.036;
  block(dock,m.wood,0,y-.025,j*.093,j<7?.38:.69,.05,.091);
  if(j%2===1&&j>=5)for(const side of [-1,1]){
   const u=side*(j<7?.205:.33);
   block(dock,m.wood,u,y-.22,j*.093,.047,.75,.047);
   block(dock,m.gold,u,y+.15,j*.093,.062,.036,.062);
  }
 }
}
