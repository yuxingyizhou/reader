import {sample} from './samples';
import {campus} from './campus';
import {town} from './town';
import {junk} from './boats';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {literaryRise,streetPlan,streets,dockAt,jetty,riverX,bridgeZ,span} from './streets';
import {academy,monument,waterHouse} from './landmarks';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {block,group,landmark,place} from './models';
import {random,tau,type Palette} from './surfaces';

export function design(name:string,i:number){
 if(/^(其它|其他|未分类|未探索)$/.test(name))return 5;
 if(/哲|思想|宗教|社会/.test(name))return 2;
 if(/科|技术|计算|编程|数学/.test(name))return 4;
 if(/自然|地理|生物|环境/.test(name))return 3;
 if(/历史|传记|政治|文明/.test(name))return 0;
 if(/文|小说|诗|艺术/.test(name))return 1;
 return 0;
}
// Merge static parts by surface, keeping animated pivots out of the batch.
export function batch(root:T.Group){
 const parts=new Map<T.Material,T.BufferGeometry[]>();
 root.updateMatrixWorld();
 root.traverse(node=>{
  if(!(node instanceof T.Mesh))return;
  const g=node.geometry.index?node.geometry.toNonIndexed():node.geometry;
  g.applyMatrix4(node.matrixWorld);
  const list=parts.get(node.material)??[];list.push(g);parts.set(node.material,list);
  node.geometry.dispose();
 });
 root.clear();
 for(const [material,list] of parts){
  const merged=place(root,mergeGeometries(list),material);
  if(material.transparent&&!material.depthWrite)merged.castShadow=false;list.forEach(g=>g.dispose());
 }
}

function bust(root:T.Group,x:number,y:number,z:number,writer:boolean,invalidate:()=>void){
 const pedestal=group(root,x,y,z);
 pedestal.rotation.y=.15;
 new GLTFLoader().load(writer?'/atlas/luxun.glb':'/atlas/marx.glb',({scene})=>{
  scene.traverse(o=>{
   if(!(o instanceof T.Mesh))return;
   if(!root.parent){o.geometry.dispose();o.material.dispose();return;}
   o.castShadow=o.receiveShadow=true;
  });
  if(!root.parent)return;
  const bounds=new T.Box3().setFromObject(scene);
  const scale=(1.74*.96*6*.8)/(root.scale.x*(bounds.max.y-bounds.min.y));
  scene.scale.setScalar(scale);
  scene.position.y=-bounds.min.y*scale;
  pedestal.add(scene);invalidate();
 });
}

export function island(style:number,index:number,m:Palette,low:boolean,wheels:T.Group[],invalidate:()=>void){
 const middle=new T.Group();
 const root=new T.Group(),buildings=new T.Group(),detail=new T.Group();
 if(style===5){
  const vessel=group(root,0,0,0);
  const ship=junk(m,true);batch(ship);ship.scale.setScalar(.88);vessel.add(ship);
  const asset=typeof document==="undefined"?undefined:sample(root,vessel,"library-ship",ship,m,invalidate);
  return {root,middle,asset,detail,height:undefined,obstacles:[],vessel};
 }
 const seed=style===3?109:style===1?30:style*17+index*9+13,r=random(seed),phase=seed*.41;
 const stretch=[.72,.79,.73,.74,.75][style];
 const inland=(a:number)=>{
  if(style===2)return 5.54+.29*Math.cos(3*a+.6)+.21*Math.sin(5*a)+.13*Math.cos(8*a);
  const bays=[.44*Math.cos(2*a),.52*Math.sin(3*a),.4*Math.cos(4*a),-.52*Math.sin(2*a),.48*Math.cos(3*a)][style];
  const radius=Math.min(4.18,3.48+bays+.31*Math.sin(a*3+phase)+.3*Math.cos(5*a-phase)+.13*Math.sin(8*a+seed)+.08*Math.cos(a*17));
  // Preserve the channel at the ferry. The rear bank needs room for both courtyards.
  if(style===1){
   // Extend the inland ridge and lateral building plots.
   const ridge=1/((Math.cos(a)/3.264)**4+(Math.sin(a)*.79/4.61)**4)**.25;
   return Math.max(4.96/(Math.abs(Math.cos(a))**6+(Math.abs(Math.sin(a))*.79*2.32)**6)**(1/6),1.34*Math.max(radius,ridge*(1+.034*Math.cos(7*a))*T.MathUtils.smoothstep(-Math.sin(a),0,.61)));
  }
  const expansion=(style===4?1.47:style===0?1.36:1.34)*(style===0?Math.max(radius,3.68*T.MathUtils.smoothstep(-Math.sin(a),.12,.61)):radius);
  // A bearing-dependent minimum keeps the market and radar on solid ground.
  if(style===0&&Math.cos(a)<0)return Math.max(expansion,4.56-.41*Math.sin(a)**2);
  if(style===4&&Math.cos(a)>0)return Math.max(expansion,4.31-.39*Math.sin(a)**2);
  return expansion;
 };
 // Preserve navigable water at the head of each existing jetty.
 const coast=(a:number)=>{
  const radius=inland(a);
  if(style===2||Math.sin(a)<=0)return radius;
  const opening=T.MathUtils.smoothstep(Math.sin(a),.54,.88);
  const z=style===3?2.32:style===4?2.18:2.49;
  return T.MathUtils.lerp(radius,Math.min(radius,z/(stretch*Math.sin(a))),opening);
 };
 const rim=Array.from({length:180},(_,i)=>{
  const a=i*tau/180,r=coast(a)*1.006;
  return new T.Vector3(r*Math.cos(a),.037,r*Math.sin(a)*stretch);
 });
 const shoreline=new T.LineLoop(new T.BufferGeometry().setFromPoints(rim),new T.LineBasicMaterial({color:0xffcd68,toneMapped:false}));
 shoreline.visible=false;root.add(shoreline);
 if(style===2){
  const backup=group(root,0,0,0);
  place(backup,new T.CylinderGeometry(3.84,4.43,.57,48),m.land,0,.164,0).scale.z=.73;
  const asset=sample(root,root,'academy',backup,m,invalidate);
  const base=group(root,-.59,.663,.856,.77);
  monument(base,m,true);

  bust(root,-.59,.898,.856,false,invalidate);
  const offshore=(x:number,z:number,r:number)=>Math.hypot(x,z/.73)>coast(Math.atan2(z/.73,x))+r/.68;
  const height=(x:number,z:number)=>asset.ground(x,z)??.46;
  return {root,middle,detail,asset,shoreline,offshore,hasPier:false,height,obstacles:[],vessel:undefined};
 }
 const plan=streetPlan(style);
 const stream=(z:number)=>style===0?riverX:riverX+(.16*Math.sin(z*2+phase*.1)+.06*z)*smooth(Math.abs(z-bridgeZ),.35,1.8);
 const radial=(x:number,z:number)=>Math.hypot(x,z/stretch)/coast(Math.atan2(z/stretch,x));
 const smooth=T.MathUtils.smoothstep;
 function height(x:number,z:number){
  const d=radial(x,z);
  const peak=(cx:number,cz:number,w:number)=>Math.exp(-((x-cx)**2+(z-cz)**2)/w);
  const rough=.12*Math.sin(x*8+z*3)*Math.cos(z*6)+.045*Math.cos(x*15-z*11);
  if(style===4){
   const slope=smooth(d,.77,1.01);
   const hill=peak(-2.15,-1.04,.61)*.95+peak(-.97,-1.72,.48)*.53;
   const back=smooth(Math.max(-x-1.61,-z-1.38),0,.5);
   const lawn=.421+back*(hill+rough*.45);
   const grade=T.MathUtils.lerp(lawn,-.17,slope*smooth(Math.hypot(x-2.835,z-.17),.472,.795));
   const beach=1-smooth(Math.abs(x-1.12),.31,.57);
   return T.MathUtils.lerp(grade,.421-.62*smooth(z,1.79,2.52),beach*smooth(z,1.45,1.76));
  }
  if(style===0){
   const rise=.224*(1-smooth(Math.hypot((x-.96)/.88,(z+1.59)/.69),.87,1.29));
   const bank=.42+rise+.48*peak(-2.71,-1.42,.25)+rough*smooth(d,.78,1);
   const shelf=1-smooth(d,z<0 ? .886 : .82,1.01);
   const channel=smooth(Math.abs(x-riverX),.265,.421);
   let h=T.MathUtils.lerp(-.156,bank,channel*shelf);
   if(z>1.8)h=T.MathUtils.lerp(h,.42-.4*smooth(z,1.8,2.46)-.19*smooth(z,2.46,2.72),1-smooth(Math.abs(x-1.12),.26,.55));
   return T.MathUtils.lerp(.416,h,smooth(Math.max(Math.abs(x+2.895)-.61,Math.abs(z-1.134)-.32),0,.24));
  }
  if(style===1){
   const garden=smooth(-z,1.54,2.114)*smooth(Math.abs(x),1.51,2.447);
   const lawn=.42+literaryRise(z)+garden*(.196+.419*peak(-2.15,-2.58,.79)+rough*.53);
   let apron=0;
   for(const [a,b] of plan.homes){
    apron=Math.max(apron,1-smooth(Math.max(Math.abs(x-a)-.49,Math.abs(z-b)-.43),0,.164));
   }
   const margin=T.MathUtils.lerp(d,Math.min(d,.858),apron*(1-smooth(d,.958,1.006)));
   let y=T.MathUtils.lerp(-.145,lawn,(1-smooth(margin,.864,1.015))*Math.max(smooth(Math.abs(x-stream(z)),.251,.36),smooth(-z,1.42,1.911)));
   if(z>1.75)y=T.MathUtils.lerp(y,.42-.66*smooth(z,1.79,2.69),1-smooth(Math.abs(x-1.12),.29,.53));
   return y;
  }
  const range=(peak(-1.61+.27*Math.cos(phase),-.88,.57)*(1.53+.44*Math.cos(phase))+peak(.55,-1.39,.65)*(.89+.55*Math.sin(phase))+peak(1.9,-.72,.39)*.83)*(style===3?1.62:1);
  // Terraces and foundations share the same grade as the street mesh.
  const streetDistance=plan.distance(x,z);
  const terrace=smooth(streetDistance,.21,.49)*smooth(Math.hypot(x-1.12,z-.03),.89,1.21)
    *smooth(Math.hypot(x+1.68,z-.21),.68,1.03);
  const district=Math.hypot(x/2.42,(z-.52)/1.35);
  const city=1-Math.min(terrace,smooth(district,.83,1.19));

  const floor=.42+(range+rough*(.48+range))*(1-city);
  const edge=smooth(d,.68,1.04)*(1-city);
  const valley=smooth(Math.abs(x-stream(z)),.15,.44);
  let y=T.MathUtils.lerp(-.12,floor,valley)*(1-edge)-edge*.04-Math.max(0,d-1)*1.1*(1-city);
  if(z>1.75){
   const shore=.42-.39*smooth(z,1.75,2.43)-.32*smooth(z,2.43,2.75);
   y=T.MathUtils.lerp(y,shore,1-smooth(Math.abs(x-1.12),.29,.53));
  }
  return y;
 }
 const n=style===0?156:low?88:128,rows=style===0?62:low?34:50,points=[],uv=[],colors=[],indices=[];
 for(let j=0;j<=rows;j++)for(let i=0;i<=n;i++){
  const a=i/n*tau,d=j/rows*1.25,dist=d*coast(a),x=dist*Math.cos(a),z=dist*Math.sin(a)*stretch,y=height(x,z);
  points.push(x,y,z);uv.push(x*.67,z*.67);
  const c=new T.Color('#ffda94').lerp(new T.Color('#97c959'),smooth(y,.12,.31))
   .lerp(new T.Color('#448c51'),smooth(y,.41,.82)).lerp(new T.Color('#a19685'),smooth(y,.8,1.26))
   .lerp(new T.Color('#fff8e3'),smooth(y,1.52,2.05));
  c.multiplyScalar(.99+.09*Math.sin(x*11+z*5)+.06*r());colors.push(c.r,c.g,c.b);
  const k=j*(n+1)+i;
  if(i<n&&j<rows)indices.push(k,k+1,k+n+1,k+1,k+n+2,k+n+1);
 }
 const geo=new T.BufferGeometry();geo.setIndex(indices);
 for(const [name,list,size] of [['position',points,3],['uv',uv,2],['color',colors,3]] as const)geo.setAttribute(name,new T.Float32BufferAttribute(list,size));
 geo.computeVertexNormals();place(root,geo,m.land);
 if(style===3){const dock=new T.Group();dockAt(dock,m,style,plan.quay);batch(dock);dock.name="jetty";root.add(dock);}
 else streets(buildings,m,style,plan);
 // Additive falloff on the paving keeps lamp pools local without shadow passes.
 const glow=new T.ShaderMaterial({
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  uniforms:{strength:{value:0}},
  vertexShader:'varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'varying vec2 v; uniform float strength; void main(){float a=1.-smoothstep(0.,.5,length(v-.5));gl_FragColor=vec4(1.,.55,.18,strength*a*a);}'
 });
 const pools=new T.Group();
 if(style!==4)for(const x of [riverX-span,riverX+span])for(const side of [-1,1]){
  const patch=place(pools,new T.PlaneGeometry(.84,.84),glow,x,.469,bridgeZ+side*.19);
  patch.rotation.x=-Math.PI/2;
 }
 if(style!==2)for(const x of [.79,1.45]){
  place(pools,new T.PlaneGeometry(.62,.62),glow,x,.209,2.82).rotation.x=-Math.PI/2;
 }
 if(style===0)for(const z of [-1.46,-.39,.23,1.24,1.718])for(const sign of [-1,1]){
  place(pools,new T.PlaneGeometry(.63,.63),glow,riverX+sign*.524,.453,z).rotation.x=-Math.PI/2;
 }
 batch(pools);root.add(pools);
 pools.children[0].castShadow=false;
 pools.children[0].onBeforeRender=()=>{glow.uniforms.strength.value=m.window.emissiveIntensity*.23;};
 const hub=group(buildings,1.12,.445,.015,style===3?.74:.79);
 let animateTown=style===0?town(root,buildings,m,batch,detail,middle):undefined;
 let asset:ReturnType<typeof sample>|undefined;
 if(style===1){
  const site=group(root,0,0,0);
  const backup=group(site,1.12,.445,-.19,.66);
  academy(backup,m);
  asset=sample(root,site,'bookshop',backup,m,invalidate);
 }
 else if(style===4)animateTown=campus(buildings,detail,m,low,root,batch,middle);
 else if(style!==0)landmark(hub,m,style,wheels);
 if(style===1){
  const statue=group(buildings,-1.54,.665,.21,.73);
  statue.rotation.y=.15;
  monument(statue,m,false);
  bust(root,-1.54,.888,.21,true,invalidate);
  // Inlaid memorial court and seats facing the inscription.
  const plaza=group(buildings,-1.54,.59,.21,.676);
  place(plaza,new T.CylinderGeometry(.9,.954,.28,32),m.rock,0,-.146,0);
  for(let i=0;i<2;i++){
   place(plaza,new T.CylinderGeometry(.901-i*.078,.901-i*.078,.026,32),i?m.wall:m.rock,0,i*.02,0);
  }
  for(const side of [-1,1]){
   const bench=group(plaza,side*.647,.045,.489,.9);
   bench.rotation.y=side*.75;
   for(const x of [-.158,.158])block(bench,m.rock,x,.06,0,.061,.13,.15);
   for(const z of [-.06,0,.06])block(bench,m.wood,0,.143,z,.472,.026,.049);
  }
 }
 const sites=plan.homes;
 for(const [x,z] of style===1?[]:sites){
  const house=group(buildings,x,.448,z,.59);
  if(z>bridgeZ)house.rotation.y=Math.PI;
  waterHouse(house,m,Math.abs(x)>1.94?2:1);
 }
 if(style===3){
  // A shaded lookout at the western end of the promenade.
  const rest=group(buildings,-1.68,.45,.21);
  block(rest,m.rock,0,-.04,0,.73,.08,.58);
  for(const dx of [-.23,.23])block(rest,m.wood,dx,.085,0,.05,.17,.16);
  block(rest,m.wood,0,.17,0,.64,.044,.17);
  block(rest,m.wood,0,.259,-.085,.64,.133,.026);
 }
 if(style===3){
  // Steps and a timber landing reach the raised viewing pavilion.
  for(let j=0;j<10;j++){
   block(buildings,m.wood,1.12,.448+j*.074,.83-j*.055,.424,.068,.068);
   for(const side of [-1,1])block(buildings,m.wood,1.12+side*.204,.448+j*.037,.83-j*.055,.033,.074*j+.07,.041);
  }
  const fall=group(buildings,riverX,0,-.85);
  for(const side of [-1,1])for(let i=0;i<4;i++){
   const stone=place(fall,new T.DodecahedronGeometry(.34),m.rock,side*(.31+.08*r()),.22+i*.24,-.09*i);
   stone.scale.set(.77,1.12,.86);
  }
  for(let i=-3;i<=3;i++){
   const path=new T.CatmullRomCurve3([new T.Vector3(i*.04,1.16,-.42),new T.Vector3(i*.04,1.13,-.14),
    new T.Vector3(i*.045,.89,-.015),new T.Vector3(i*.05,.05,.1),new T.Vector3(i*.056,.024,.27)]);
   place(fall,new T.TubeGeometry(path,16,.037,6),m.cascade);
   place(fall,new T.SphereGeometry(.067,6,4),m.sail,i*.047,.053,.14+r()*.13);
  }
 }
 const clear=(x:number,z:number)=>plan.distance(x,z)<.32||
  (Math.abs(z-bridgeZ)<.42&&Math.abs(x-riverX)<span+.12)||
  (Math.abs(x-1.12)<.52&&z>1.64)||
  (style===0&&x>-3.1&&x<3.82&&z>-2.12&&z<1.86)||
  (style===4&&x>-2.21&&x<3.48&&z>-1.47&&z<2.11);
 if(style===1){
  // Short stone embankments leave the bridge opening and river mouths clear.
  for(const side of [-1,1]){
   for(let j=0;j<24;j++){
    const z=-1.08+j*.117;
    if(Math.abs(z-bridgeZ)<.26)continue;
    const x=stream(z)+side*.354,lift=literaryRise(z);
    block(buildings,m.rock,x,.18+lift/2,z,.14,.446+lift,.12);
    block(buildings,m.wall,x,.412+lift,z,.16,.047,.114);
   }
   const lamp=group(buildings,stream(1.47)+side*.367,.434,1.47);
   block(lamp,m.wood,0,.22,0,.031,.45,.031);
   block(lamp,m.ink,0,.46,0,.178,.027,.154);
   block(lamp,m.red,0,.362,0,.097,.142,.097);
   block(lamp,m.window,0,.361,0,.101,.09,.101);
  }
 }
 const forest=new T.Group(),rocks=new T.Group();
 if(style===1){
  // The orchard follows the hill behind the printing courtyard.
  for(let i=0;i<159;i++){
   const x=r()*8.32-4.16,z=r()*8.14-5.89,y=height(x,z);
   if((Math.abs(x)>2.91&&z> -1.92&&z<1.52)||(Math.abs(x)<1.742&&z< -1.72&&z> -3.852)||y<.31||Math.abs(x-stream(z))<.42||plan.distance(x,z)<.34)continue;
   if(!(z< -1.56||Math.abs(x)>2.88||z>1.82&&x<-.68))continue;
   if(sites.some(([px,pz])=>Math.hypot(x-px,z-pz)<.585))continue;
   const tree=group(forest,x,y-.08,z,.49+r()*.68);
   place(tree,new T.CylinderGeometry(.017,.054,.48,7),m.wood,0,.227,0);
   for(let k=0;k<5;k++){
    const a=2.4*k+x,branch=group(tree,0,.23,0);
    branch.rotation.y=a;
    place(branch,new T.CylinderGeometry(.009,.022,.29,5),m.wood,.087,.103,0).rotation.z=-.675;
    const crown=place(branch,new T.SphereGeometry(.136+r()*.069,8,6),m.trees[k<2?0:k<4?1:2],.178,.215+k*.047,0);
    crown.scale.set(1.18,.76,.94);
   }
  }
  for(let j=0;j<143;j++){
   const a=tau*r(),d=coast(a)*(.92+.072*r()),x=d*Math.cos(a),z=d*stretch*Math.sin(a);
   if(Math.sin(8*a)<-.19||Math.abs(x-stream(z))<.43||z>1.68&&Math.abs(x-1.12)<.445)continue;
   const stone=place(rocks,new T.DodecahedronGeometry(.062+.133*r(),1),m.rock,x,height(x,z)-.028,z);
   stone.scale.set(1.27,.61,.9);stone.rotation.y=a;
  }
 }
 if(style===4){
  for(let j=0;j<96;j++){
   const a=tau*(j+r()*.34)/96,u=coast(a)*(.897+r()*.081);
   const x=Math.cos(a)*u,z=Math.sin(a)*u*stretch;
   if(z>1.49&&x>.67)continue;
   const rock=place(rocks,new T.DodecahedronGeometry(.089+r()*.133),m.rock,x,height(x,z)-.054,z);
   rock.rotation.set(r(),a,r());rock.scale.set(1,.84+r()*.48,.87);
  }
  for(const [x,z] of [[-2.56,-.49],[-2.14,-.72],[-1.54,-1.57],[-.84,-1.623],[-.3,-1.64]]){
   const trunk=group(forest,x,height(x,z)-.07,z);
   block(trunk,m.wood,0,.335,0,.087,.706,.089);
   for(let i=0;i<8;i++){
    const a=i*2.4;
    const bud=place(trunk,new T.DodecahedronGeometry(.235+r()*.11),m.trees[i%3],Math.sin(a)*.284,.643+r()*.317,.27*Math.cos(a));
    bud.scale.y=.765;
   }
  }
 }
 if(style===0){
  // Break up the seawall with clustered stones, flowering trees and low hedges.
  for(let j=0;j<115;j++){
   const a=tau*(j+r()*.55)/115,u=coast(a)*(.921+r()*.067);
   const x=Math.cos(a)*u,z=Math.sin(a)*u*stretch;
   if(Math.abs(x-riverX)<.49||z>1.55&&Math.abs(x-1.12)<.77)continue;
   const b=place(rocks,new T.DodecahedronGeometry(.075+r()*.115),m.rock,x,height(x,z)-.013,z);
   b.rotation.set(r(),a,r());b.scale.set(1,.71+r()*.48,.77);
  }
  for(const [x,z,k] of [[-2.64,-1.07,.85],[-2.356,1.768,.69],[-1.13,-1.94,.68],[-.93,-.24,.45],
   [-1.23,1.97,.72],[.19,-1.8,.74],[1.97,-1.4,1.07],[2.51,-.61,.81],[1.99,1.53,.74],[.466,1.77,.42]]){
   const trunk=group(forest,x,height(x,z)-.086,z,k);
   place(trunk,new T.CylinderGeometry(.035,.071,.61,7),m.wood,0,.271,0);
   const pink=r()<.37;
   for(let j=0;j<10;j++){
    const a=j*2.4;
    const bud=place(trunk,new T.DodecahedronGeometry(.152+r()*.087),pink?m.blossoms[j%3]:m.trees[1+j%2],Math.sin(a)*.204,.536+r()*.234,.193*Math.cos(a));
    bud.scale.y=.81;
   }
  }
 }

 if(style!==1)for(let i=0;i<(low?122:216);i++){
  const x=(r()-.5)*7.7,z=(r()-.5)*5.8,y=height(x,z),d=radial(x,z);
  if(clear(x,z)||d>1.09||Math.abs(x-stream(z))<.35)continue;
  if(y>1.2)continue;
  if(y<.21||y>1.12){
   const stone=place(rocks,new T.DodecahedronGeometry(.06+r()*.19),m.rock,x,y,z);
   stone.scale.set(1,.55+r(),.68);stone.rotation.y=r()*tau;continue;
  }
  if(Math.hypot(x+1.68,z-.21)<((style===1) ? .98 : .55))continue;
  if(style===4&&(r()<.69||(Math.abs(x+1.62)<1.06&&Math.abs(z-1.48)<.67)))continue;

  if(Math.hypot(x-1.06,z+.22)<1.06||sites.some(([a,b])=>Math.hypot(a-x,b-z)<.45)||Math.abs(z-bridgeZ)<.27&&Math.abs(x)<2.55)continue;
  const tree=group(forest,x,y-.07,z,.48+r()*.86);
  block(tree,m.wood,0,.18,0,.052,.42,.052);
  if(style===3&&r()<.89){
   const blossoms=m.blossoms[Math.floor(r()*3)];
   for(let j=0;j<5;j++){
    const a=j*tau/5;
    const bloom=place(tree,new T.DodecahedronGeometry(.232),j===0?m.blossoms[1]:blossoms,.16*Math.cos(a),.45+r()*.21,.16*Math.sin(a));
    bloom.scale.y=.73;
   }
   block(tree,m.wood,0,.35,0,.039,.35,.039).rotation.z=.63;
  }else if(y>.58||r()<.44){
   tree.rotation.y=x*13;
   for(let j=0;j<4;j++){
    const crown=place(tree,new T.ConeGeometry(.226-.037*j,.34,8),m.trees[j>=2?1:0],0,.305+j*.14,0);
    crown.rotation.y=j*.73;crown.rotation.z=.025*Math.sin(j+x);
   }
  }else{
   const mat=m.trees[r()<.18?3+Math.floor(r()*2):Math.floor(r()*3)];
   for(let j=0;j<4;j++){
    const a=j*2.4+x;
    const crown=place(tree,new T.DodecahedronGeometry(.168),j===3?m.trees[2]:mat,.116*Math.cos(a),.343+.066*j,.12*Math.sin(a));
    crown.rotation.y=a;crown.scale.y=.83;
   }
  }
 }
 // Terraced rows of sunlit grasses and flowers recede at overview distance.
 if(style!==1)for(let i=0;i<330;i++){
  const a=r()*tau,d=coast(a)*(.61+r()*.22),x=d*Math.cos(a),z=d*Math.sin(a)*stretch,y=height(x,z);
  if(clear(x,z)||y<.23||y>.54)continue;
  place(detail,new T.ConeGeometry(.035,.1,4),m.trees[i%8===0?4:2],x,y+.034,z);
 }
 for(const part of [buildings,forest,rocks,middle,detail]){batch(part);root.add(part);}
 // Walkable surfaces and major building volumes in local island coordinates.
 const obstacles=(style===1?[]:sites).map(([x,z])=>new T.Box3(
  new T.Vector3(x-.31,.35,z-.26),new T.Vector3(x+.31,z<bridgeZ?1.25:.96,z+.26)));
 const barrier=(x:number,z:number,w:number,d:number,h:number)=>obstacles.push(new T.Box3(
  new T.Vector3(x-w,.3,z-d),new T.Vector3(x+w,h,z+d)));
 if(style===0){
  barrier(3.16,.038,.49,.421,1.26);
  barrier(-2.895,1.134,.582,.287,.931);
  barrier(.96,-1.59,.53,.4,1.84);
  for(const [x,z] of [[-1.666,.067],[-2.61,.067],[-1.68,-1.44],[-1.68,1.446]])barrier(x,z,.29,.27,1.25);
 }else if(style===1){
  for(const x of [-3.655,3.619])barrier(x,-.652,.327,1.009,1.64);
  barrier(1.12,-.19,.639,.393,2.08);
  barrier(0,-3.15,1.579,.534,2.545);
  for(const [x,z] of sites)barrier(x,z,.395,.352,1.37+literaryRise(z));
 }
 else if(style!==4&&style!==3)barrier(1.12,.015,.62,.49,1.95);
 if(style===1)barrier(-1.54,.21,style===1?.29:.53,.31,style===1?1.28:2.47);
 if(style===4){
  barrier(2.886,-.938,.51,.39,1.04);
  barrier(2.835,.17,.431,.412,1.57);
  barrier(.34,-.5,1.95,.86,1.47);
  barrier(.13,-.67,1.28,.53,2.07);
  barrier(1.56,-.58,.5,.5,2.6);
  barrier(-1.58,.98,.54,.57,1.44);
 }
 if(style===3){
  const backup=new T.Group();
  for(const child of [...root.children])if(child!==shoreline&&child.name!=='jetty')backup.add(child);
  root.add(backup);
  asset=sample(root,root,'karst',backup,m,invalidate);
 }
 function ground(x:number,z:number){
  if(style===3){
   const y=asset?.ground(x,z);
   if(y!==undefined&&!(Math.abs(x-1.12)<.35&&z>1.8&&z<3.08))return y;
  }
  if(style===1&&Math.abs(x)<.415&&z>=-2.601&&z< -2.057){
   return 1.262-.056*Math.floor((z+2.601)/.068);
  }
  const u=(x-riverX)/span;
  if(style!==4&&Math.abs(u)<1&&(Math.abs(z-bridgeZ)<.22||(style===0&&Math.abs(z+.82)<.22)))return .465+.22*(1-u*u);
  if(style!==2&&Math.abs(x-1.12)<.35&&z>1.8&&z<3.08)return .444-Math.min(7,(z-1.8)/.093)*.036;
  return height(x,z);
 }
 const offshore=(x:number,z:number,r:number)=>{
  if(style===4&&Math.abs(x-2.04)<.67+r&&Math.abs(z-2.344)<.32+r)return false;
  if(style===0&&Math.hypot(x-.556,z-2.686)<r+.42)return false;
  if(radial(x,z)<1)return false;
  for(let i=0;i<8;i++){
   const a=i*tau/8;
   if(radial(x+r*Math.cos(a),z+r*Math.sin(a))<1.01)return false;
  }
  return true;
 };
 return {root,middle,detail,asset,pier:jetty(style,plan.quay),animateTown,shoreline,offshore,hasPier:style!==2,height:ground,obstacles,vessel:undefined};
}
