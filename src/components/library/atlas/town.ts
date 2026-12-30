import * as T from 'three';
import {block,group,place} from './models';
import {academy,eaves,gate,waterHouse} from './landmarks';
import {canalBoat} from './boats';
import {riverX,street} from './streets';
import {tau,type Palette} from './surfaces';

function wall(p:T.Group,m:Palette,x:number,z:number,w:number,side=false){
 const g=group(p,x,0,z);
 if(side)g.rotation.y=Math.PI/2;
 block(g,m.rock,0,.018,0,w,.115,.08);
 block(g,m.wall,0,.17,0,w,.24,.074);
 block(g,m.ink,0,.304,0,w+.018,.042,.112);
 for(const s of [-1,1])block(g,m.ink,0,.284,.056*s,w,.018,.016);
}

function court(p:T.Group,m:Palette,floors:number){
 block(p,m.rock,0,-.161,0,.89,.305,.99);
 const home=group(p,0,0,-.21,.61);
 home.scale.x=.773;
 waterHouse(home,m,floors);
 for(const s of [-1,1]){
  wall(p,m,s*.434,.025,.94,true);
  wall(p,m,s*.292,.482,.296);
  block(p,m.wood,s*.129,.172,.48,.032,.36,.051);
  block(p,m.rock,s*.31,.04,.24,.14,.104,.15);
  place(p,new T.DodecahedronGeometry(.106),m.trees[s+1],s*.31,.17,.24);
 }
 for(let i=0;i<4;i++)block(p,m.wall,0,-.004,.12+i*.108,.21,.014,.10);
 eaves(p,m,.344,.406,.228,.101);
}

function willow(p:T.Group,m:Palette,x:number,z:number){
 const g=group(p,x,street,z);
 const v=(a:number,y:number,b:number)=>new T.Vector3(a,y,b);
 const branch=(pts:T.Vector3[],r:number,mat:T.Material)=>place(g,new T.TubeGeometry(new T.CatmullRomCurve3(pts),7,r,4),mat);
 branch([v(0,-.1,0),v(.069,.36,0),v(.01,.68,.03)],.044,m.wood);
 for(let i=0;i<18;i++){
  const a=i*tau/18,dx=Math.cos(a),dz=Math.sin(a),r=.23+.092*Math.cos(3*a),y=.65+.093*Math.sin(5*a);
  if(i%3===0)branch([v(.045,.45,0),v(dx*.13,y-.065,dz*.13),v(dx*r,y,dz*r)],.019,m.wood);
  const tuft=place(g,new T.DodecahedronGeometry(.156),m.trees[2],dx*r*.67,y,dz*r*.67);
  tuft.scale.y=.65;
  branch([v(dx*r*.66,y,dz*r*.66),v(dx*r,y-.14,dz*r),v(dx*r+.045,.12+.16*Math.sin(a*7)**2,dz*r)],.016,m.trees[i%3?2:1]);
 }
}

function garden(root:T.Group,m:Palette){
 const g=group(root,1.4,street,0);
 // A through-opening, with a ring of dark stone on both faces.
 const panel=new T.Shape();
 panel.moveTo(-.92,-.055).lineTo(.92,-.055).lineTo(.92,.53).lineTo(-.92,.53).closePath();
 const hole=new T.Path();hole.absarc(-.28,.246,.244,0,tau,true);panel.holes.push(hole);
 place(g,new T.ExtrudeGeometry(panel,{depth:.062,bevelEnabled:false}),m.wall,0,0,.884);
 for(const z of [.88,.95])place(g,new T.TorusGeometry(.245,.019,6,36),m.ink,-.28,.246,z);
 block(g,m.ink,0,.54,.916,1.88,.045,.126);
 for(const x of [-.72,.21,.64]){
  block(g,m.wood,x,.276,.953,.169,.17,.018);
  for(const s of [-1,1])for(const t of [-1,1]){
   block(g,m.wall,x+.032*s,.276+.032*t,.968,.098,.011,.012).rotation.z=-s*t*.785;
   block(g,m.wall,x+.066*s,.276+.066*t,.968,.056,.01,.012).rotation.z=-s*t*.785;
  }
 }
 // Open galleries along the far and eastern banks.
 for(const [x,z,angle,length] of [[0,-.605,0,1.68],[.8,-.02,Math.PI/2,1.14]]){
  const walk=group(g,x,0,z);walk.rotation.y=angle;
  block(walk,m.rock,0,-.018,0,length,.094,.318);
  for(let i=0;i<=4;i++)for(const s of [-1,1])
   block(walk,m.wood,length*(i/4-.5),.218,s*.127,.029,.414,.029);
  block(walk,m.wood,0,.415,0,length,.049,.272);
  eaves(walk,m,.42,length+.16,.45,.139);
 }
 const pond=group(g,-.06,0,.104);
 for(const [r,y,mat] of [[1,-.033,m.rock],[.93,.005,m.cascade]] as const){
  place(pond,new T.CylinderGeometry(r,r,.069,42),mat,0,y,0).scale.set(.63,1,.45);
 }
 for(let i=0;i<15;i++){
  const a=i*2.4,x=.434*Math.cos(a),z=.28*Math.sin(a);
  place(pond,new T.CylinderGeometry(.046,.046,.01,9),m.trees[1],x,.045,z);
  if(i%3===0)for(let k=0;k<5;k++)place(pond,new T.OctahedronGeometry(.033),m.blossoms[1],x+.018*Math.sin(k*1.26),.077,z+.018*Math.cos(k*1.26)).scale.y=1.34;
 }
 for(let i=0;i<7;i++){
  const a=i*tau/7;
  const stone=place(pond,new T.DodecahedronGeometry(.082),m.rock,.117*Math.cos(a),.197+.144*Math.sin(a),.041*Math.sin(3*a));
  stone.scale.set(1,1.46,.77);stone.rotation.z=-a;
 }
 willow(root,m,2.36,.69);willow(root,m,.39,.31);willow(root,m,-.83,1.57);
}

// A narrow oval lets the boat pass both arches on the centreline. Slow
// each turn without reversing the hull in a single frame.
export function ferryPose(seconds:number){
 const a=seconds*tau/46,c=Math.cos(a),s=Math.sin(a);
 const width=.036+.116*c**6;
 return {x:riverX+width*s,z:.36+2.31*c,yaw:Math.atan2(width*c-.696*c**5*s*s,-2.31*s)};
}

export function town(root:T.Group,buildings:T.Group,m:Palette,batch:(g:T.Group)=>void,detail:T.Group,middle:T.Group){
 for(const [x,z,n] of [[-1.666,.067,2],[-2.61,.067,1],[-1.68,-1.44,1]]){
  court(group(buildings,x,street,z,.93),m,n);
  const yard=group(detail,x,street,z,.93);
  for(const sign of [-1,1]){
   const panel=group(middle,x+sign*.29*.93,street+.17*.93,z+.523*.93,.93);
   block(panel,m.ink,0,0,0,.143,.124,.011);
   for(let j=-2;j<=2;j++){
    block(panel,m.wall,j*.033,0,.009,.009,.124,.009);
    block(panel,m.wall,0,j*.029,.011,.143,.009,.009);
   }
   const door=group(yard,sign*.056,.151,.458);
   door.rotation.y=-sign*.34;
   block(door,m.wood,0,0,0,.114,.296,.019);
   for(let i=-2;i<=2;i++)block(door,m.ink,i*.02,.034,.013,.008,.18,.006);
   place(door,new T.TorusGeometry(.012,.003,5,12),m.gold,-sign*.031,-.038,.016);
   const parapet=group(middle,x,street,z,.93);
   for(let j=0;j<3;j++){
    const y=.321+.118*n+.089*j;
    block(parapet,m.wall,sign*.399,y,-.209,.052,.215,.586-.161*j);
    block(parapet,m.ink,sign*.399,y+.109,-.209,.077,.031,.615-.161*j);
   }
  }
 }
 for(let row=0;row<6;row++){
  for(let col=0;col<5;col++){
   block(buildings,m.rock,-2.009+col*.164+(row%2)*.026,-.07+row*.091,1.448,.161,.089,.677);
  }
 }
 // Three narrow riverside stalls share one stone apron.
 block(buildings,m.rock,-2.895,.286,1.134,1.17,.315,.582);
 for(let i=0;i<3;i++){
  const stall=group(buildings,-3.279+.384*i,street,1.211);
  block(stall,m.wood,0,.091,0,.312,.173,.215);
  for(const side of [-1,1]){
   block(stall,m.wood,.141*side,.22,.059,.021,.453,.02);
   block(stall,i===1?m.slate:m.sail,0,.426,.081*side,.363,.026,.182).rotation.x=side*.32;
  }
  for(let j=0;j<4;j++){
   place(stall,new T.CylinderGeometry(.034,.029,.049,8),m.wood,j*.072-.108,.202,-.036);
   place(stall,new T.DodecahedronGeometry(.032),m.trees[(j+i)%4],j*.072-.108,.235,-.036);
  }
 }
 const tea=group(buildings,-1.68,street,1.446,.68);
 tea.rotation.y=Math.PI;waterHouse(tea,m,2);
 garden(buildings,m);
 // A tea terrace opens directly onto the east gallery.
 const terrace=group(buildings,3.16,street,.038);
 block(terrace,m.rock,-.115,-.119,0,1.268,.262,.948);
 for(const s of [-1,1]){
  for(const t of [-1,1])block(terrace,m.wood,s*.387,.257,t*.368,.038,.51,.038);
  block(terrace,m.wood,0,.484,s*.368,.897,.057,.054);
  block(terrace,m.wood,.018,.159,s*.272,.552,.033,.082);
  for(const t of [-1,1])block(terrace,m.wood,t*.203,.078,s*.272,.041,.153,.069);
 }
 eaves(terrace,m,.51,1.08,1.023,.274);
 place(terrace,new T.CylinderGeometry(.184,.184,.032,16),m.wood,0,.218,0);
 place(terrace,new T.CylinderGeometry(.041,.095,.21,9),m.wood,0,.108,0);
 for(let j=0;j<3;j++)place(middle,new T.CylinderGeometry(.026,.019,.044,8),m.wall,3.16+.091*Math.sin(j*2),street+.255,.038+.091*Math.cos(j*2));
 gate(group(buildings,1.12,street,1.55,.68),m);
 block(buildings,m.rock,.96,.43,-1.59,1.42,.4,1.175);
 const hall=group(buildings,.96,.646,-1.59,.734);
 academy(hall,m);
 for(const side of [-1,1]){
  wall(hall,m,.91*side,.02,1.39,true);
  wall(hall,m,.629*side,.738,.61);
 }
 for(let i=0;i<6;i++)block(buildings,m.rock,.96,.423+i*.036,-.78-i*.066,.47,.073,.08);
 for(const side of [-1,1]){
  for(let j=0;j<32;j++){
   const z=-1.806+j*.116,x=riverX+side*.39;
   block(buildings,m.rock,x,.184,z,.154,.455,.115);
   block(buildings,m.wall,x,.42,z,.163,.041,.115);
   block(buildings,m.rock,x+side*.253,.386,z,.35,.082,.115);
  }
 }
 // Separate emissive groups let the lamps ignite one after another at dusk.
 // Five stepped slabs from Jiangnan stoneLanding, the last one level with the pier.
 for(let j=0;j<5;j++){
  const top=street+(.194-street)*j/4;
  block(buildings,m.rock,1.12,top-.065,1.837+j*.131,.512,.124,.15);
 }
 const lamps=Array.from({length:10},(_,i)=>{
  const x=riverX+(i%2?1:-1)*.425,z=[-1.46,-.39,.23,1.24,1.718][Math.floor(i/2)];
  const mat=m.silk.clone();
  block(buildings,m.wood,x,.696,z,.026,.55,.026);
  block(buildings,m.ink,x,.975,z,.147,.034,.141);
  block(buildings,m.gold,x,.768,z,.022,.094,.023);
  place(root,new T.SphereGeometry(.063,12,8),mat,x,.877,z).scale.y=1.31;
  return mat;
 });
 const boat=canalBoat(m,false);batch(boat);root.add(boat);boat.scale.setScalar(.53);
 const moored=boat.clone();moored.scale.setScalar(.59);moored.position.set(.556,.024,2.686);root.add(moored);
 return (t:number)=>{
  const {x,z,yaw}=ferryPose(t);
  boat.position.set(x,.023+.006*Math.sin(t*1.89),z);
  boat.rotation.set(.009*Math.cos(t),yaw,.021*Math.sin(t));
  for(let i=0;i<lamps.length;i++)lamps[i].emissiveIntensity=.085+2.2*T.MathUtils.smoothstep(m.window.emissiveIntensity,.55+i*.126,.79+i*.126);
 };
}
