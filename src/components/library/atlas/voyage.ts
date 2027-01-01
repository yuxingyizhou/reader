// Jiangnan Ko / Go / Jo water navigation and Mi hull motion adapted for atlas units.
// MIT, copyright 2026 与星以舟. See public/atlas/jiangnan-LICENSE.txt.
import * as T from 'three';
import {canalBoat,junk} from './boats';
import {batch,type island} from './island';
import type {Palette} from './surfaces';
import type {Wind} from './weather';

type Point=[number,number];
type Water=(x:number,z:number)=>boolean;
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function waterRoute(start:Point,end:Point,water:Water){
 function clear(a:Point,b:Point){
  const n=Math.max(1,Math.ceil(distance(a,b)*4));
  for(let i=0;i<=n;i++)if(!water(T.MathUtils.lerp(a[0],b[0],i/n),T.MathUtils.lerp(a[1],b[1],i/n)))return false;
  return true;
 }
 if(!water(...start)||!water(...end))return null;
 if(clear(start,end))return [start,end];
 // Eight neighbours with diagonal costs. Use a bounded world grid and
 // a straight-line lower bound to avoid flooding the entire open sea.
 const width=161,limit=width*121;
 const cell=([x,z]:Point)=>Math.round(x)+80+width*(Math.round(z)+60);
 const first=cell(start),last=cell(end);
 const at=(id:number):Point=>id===first?start:id===last?end:[id%width-80,Math.floor(id/width)-60];
 const costs=new Float64Array(limit).fill(Infinity),parent=new Int32Array(limit).fill(-1);
 const open=[[first,0]],visited=new Uint8Array(limit);
 costs[first]=0;
 while(open.length){
  let best=0;
  for(let i=1;i<open.length;i++)if(open[i][1]<open[best][1])best=i;
  const id=open[best][0];open[best]=open[open.length-1];open.pop();
  if(id===last)break;
  if(visited[id])continue;
  visited[id]=1;
  const a=at(id);
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
   const next=id+dx+width*dz;
   if(next<0||next>=limit||visited[next]||Math.abs(next%width-id%width)>1)continue;
   const b=at(next),cost=costs[id]+distance(a,b);
   if(cost>=costs[next]||!clear(a,b))continue;
   parent[next]=id;costs[next]=cost;open.push([next,cost+distance(b,end)]);
  }
 }
 if(parent[last]===-1)return null;
 const path:Point[]=[];
 for(let i=last;i!==-1;i=parent[i])path.push(at(i));
 path.reverse();
 const result=[start];
 for(let i=0;i<path.length-1;){
  let j=path.length-1;
  while(j>i+1&&!clear(path[i],path[j]))j--;
  result.push(path[j]);i=j;
 }
 return result;
}

export function voyage(path:Point[]){
 const lengths=path.slice(1).map((b,i)=>distance(path[i],b));
 const total=lengths.reduce((a,b)=>a+b,0);
 function sample(d:number):Point{
  for(let i=0;i<lengths.length;i++){
   if(d<=lengths[i]){
    const u=Math.max(0,d)/lengths[i];
    return [T.MathUtils.lerp(path[i][0],path[i+1][0],u),T.MathUtils.lerp(path[i][1],path[i+1][1],u)];
   }
   d-=lengths[i];
  }
  return path[path.length-1];
 }
 let s=0,dir=1,speed=0,wait=0,yaw=Math.atan2(path[1][0]-path[0][0],path[1][1]-path[0][1]);
 return (dt:number,pace:number)=>{
  const a=sample(s-dir*.9),b=sample(s+dir*.9);
  const delta=Math.atan2(b[0]-a[0],b[1]-a[1])-yaw;
  const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
  yaw+=T.MathUtils.clamp(turn,-dt*.9,dt*.9);
  const left=dir>0?total-s:s;
  const target=wait>0||Math.abs(turn)>.85?0:pace*T.MathUtils.clamp(Math.sqrt(left/7),.16,1);
  speed+=(target-speed)*(1-Math.exp(-dt/.8));
  if(wait>0)wait-=dt;
  else if(dt>0){
   s+=dir*Math.min(speed*dt,left);
   if(left<=speed*dt){dir=-dir;speed=0;wait=7;}
  }
  const [x,z]=sample(s);
  return {x,z,yaw,speed,wait,behind:(d:number)=>sample(s-dir*d)};
 };
}

// Jiangnan berth keys, swing / warp manoeuvres and prospective traffic check.
// Sample once per half second. The same timeline drives rendering and reservations.
type Pose={x:number;z:number;yaw:number;speed:number};
type Stop={x:number;z:number;port:boolean};
const interval=.5;
function interpolate(a:Pose,b:Pose,u:number):Pose{
 const delta=b.yaw-a.yaw;
 return {x:a.x+(b.x-a.x)*u,z:a.z+(b.z-a.z)*u,yaw:a.yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*u,speed:a.speed+(b.speed-a.speed)*u};
}
function passage(origin:Pose,path:Point[],port:Stop,pace:number,radius:number){
 const frames=[origin],step=voyage(path);
 function swing(x:number,z:number,yaw:number,seconds:number){
  const a=frames[frames.length-1],b={x,z,yaw,speed:0};
  for(let i=1;i<=seconds/interval;i++)frames.push(interpolate(a,b,T.MathUtils.smoothstep(i*interval/seconds,0,1)));
 }
 const [x,z]=path[0];
 if(z!==origin.z)swing(x,z,origin.yaw,5);
 swing(x,z,step(0,pace).yaw,3);
 for(let i=0;i<500;i++){
  const {x,z,yaw,speed,wait}=step(interval,pace);
  frames.push({x,z,yaw,speed});
  if(wait){
   if(port.port){
    swing(x,z,Math.PI/2,4);
    swing(x,port.z+radius*.37+.31,Math.PI/2,5);
   }
   return frames;
  }
 }
 return null;
}
function pose(frames:Pose[],age:number){
 const f=T.MathUtils.clamp(age/interval,0,frames.length-1),i=Math.floor(f);
 return interpolate(frames[i],frames[i+1]??frames[i],f-i);
}
type Ship={boat:T.Group;radius:number;scale:number;frames:Pose[];age:number;stop:Stop;last?:Stop;delay:number;visits:number;wake:T.InstancedMesh};
function conflict(frames:Pose[],radius:number,other:Ship){
 const gap=radius+other.radius+.28;
 const n=Math.max(frames.length,other.frames.length-Math.floor(other.age/interval));
 let dx=0,dz=0;
 for(let i=0;i<n;i++){
  const a=frames[Math.min(i,frames.length-1)],b=pose(other.frames,other.age+i*interval);
  const x=a.x-b.x,z=a.z-b.z;
  if(i===0){dx=x;dz=z;}
  const vx=x-dx,vz=z-dz;
  const u=T.MathUtils.clamp(-(dx*vx+dz*vz)/(vx*vx+vz*vz||1),0,1);
  if((dx+u*vx)**2+(dz+u*vz)**2<gap*gap)return true;
  dx=x;dz=z;
 }
 return false;
}

// The overview includes the entire swept hull, even while it is at anchor.
const envelopes=new WeakMap<T.Group,T.Box3>();
export function sailingBounds(root:T.Group){
 return envelopes.get(root)!.clone();
}
function circuit(home:T.Vector3,clear:Water,strait:boolean){
 const points=[[-31,0],[-25,-13],[9,-17],[33,-10],[34,3],[15,15],[-9,17],[-22,9],[-9,1],[9,4],[3,-5],[-17,-6]];
 // The western leg follows the channel between the two rows of islands.
 if(strait)points.splice(7,1,[-31,22],[-70,27],[-99,34],[-84,37],[-37,30],[-20,15]);
 for(const scale of [1,.9,.8,.56,.33,.16]){
  const path=new T.CatmullRomCurve3(points.map(([x,z])=>new T.Vector3(home.x+scale*x,0,home.z+scale*z)),true);
  const samples=path.getSpacedPoints(384);
  if(samples.every(p=>clear(p.x,p.z)))return samples;
 }
 return [];
}
// Vary the track inside the original circuit, preserving both moorings and
// their tangents. The other boats reserve this entire lateral allowance.
const drift=2.8;
export function varyCircuit(base:T.Vector3[],clear:Water,random=Math.random){
 const box=new T.Box3().setFromPoints(base);
 for(const amplitude of [drift,drift/2,drift/4]){
  const phase=random()*2*Math.PI,frequency=2+random()*3;
  const path=base.map((point,i)=>{
   const t=i/192;
   const offset=amplitude*Math.sin(Math.PI*t)**2*Math.sin(phase+frequency*Math.PI*t);
   const dir=base[(i+1)%384].clone().sub(base[(i+383)%384]).normalize();
   return point.clone().add(new T.Vector3(-dir.z*offset,0,dir.x*offset)).clamp(box.min,box.max);
  });
  // Reject a displaced segment that folds back at a tight bend.
  if(path.every((p,i)=>clear(p.x,p.z)&&(!i||
   p.clone().sub(path[i-1]).dot(base[i].clone().sub(base[i-1]))>0)))return path;
 }
 return base;
}
function sailLeg(path:T.Vector3[],leg:number){
 const start=leg%2*192,len=path[0].distanceTo(path[1])*192;
 const steps=Math.ceil(len/((2.05+Math.random()*.75)*interval))+10;
 return Array.from({length:steps+1},(_,j)=>{
  const t=j/steps,s=start+192*(t-Math.sin(t*2*Math.PI)/(2*Math.PI));
  const i=Math.floor(s)%384,a=path[i],b=path[i+1],u=s%1;
  const dir=path[(i+1)%384].clone().sub(path[(i+383)%384]);
  return {x:a.x+(b.x-a.x)*u,z:a.z+(b.z-a.z)*u,yaw:Math.atan2(dir.x,dir.z),speed:len*(1-Math.cos(t*2*Math.PI))/(steps*interval)};
 });
}
export function fleet(scene:T.Object3D,islands:ReturnType<typeof island>[],m:Palette,low=false){
 const ports:Stop[]=[],anchors:Stop[]=[],ships:Ship[]=[];
 const dot=new T.Object3D();
 for(const land of islands){
  const {root,pier}=land;
  const {x,z}=root.position,k=root.scale.x;
  if(pier)ports.push({x:x+pier.x*k,z:z+pier.end*k,port:true});
 }
 function clearShore(x:number,z:number,r:number){
  for(const {root,vessel,offshore} of islands){
   if(vessel)continue;
   const k=root.scale.x;
   if(!offshore!((x-root.position.x)/k,(z-root.position.z)/k,(r+.32)/k))return false;
  }
  return ports.every(p=>Math.abs(x-p.x)>r+3||z>p.z+r+.08||z<p.z-4-r);
 }
 const routes=new Map<T.Group,T.Vector3[]>();
 const reserved:T.Box3[]=[];
 function outsideLane(x:number,z:number,r:number){
  return !reserved.some(b=>x>b.min.x-r&&x<b.max.x+r&&z>b.min.z-r&&z<b.max.z+r);
 }
 for(const {root,vessel} of islands)if(vessel){
  const radius=8.2*root.scale.x;
  const route=circuit(root.position,(x,z)=>clearShore(x,z,radius+1)&&outsideLane(x,z,radius+1),islands.length===6&&root.position.x>60&&root.position.z<0);
  routes.set(vessel,route);
  const points=route.length?route:[root.position];
  const limits=new T.Box3().setFromPoints(points).expandByScalar(radius+3);
  limits.max.y=11*root.scale.x;
  limits.min.y=-root.scale.x;
  envelopes.set(root,limits);
  for(let i=0;i<points.length;i+=8){
   reserved.push(new T.Box3().setFromPoints(points.slice(i,i+9)).expandByScalar(radius+drift+.65));
  }
 }
 function safe(x:number,z:number,r:number){
  return outsideLane(x,z,r)&&clearShore(x,z,r);
 }
 const extentX=Math.max(17,...islands.map(i=>Math.abs(i.root.position.x)+(i.vessel?17:33)));
 const extentZ=Math.max(16,...islands.map(i=>Math.abs(i.root.position.z)+(i.vessel?15:28)));
 for(let row=0;row<5;row++)for(let col=0;col<9;col++){
  const x=(col-4)*extentX/4+Math.sin(row*4+col)*extentX*.076,z=(row-2)*extentZ/2+Math.cos(col*4+row)*extentZ*.19;
  if(safe(x,z,1.3))anchors.push({x,z,port:false});
 }
 // Scatter initial traffic across the inner channels and outer roads.
 const score=(a:Stop)=>Math.hypot(a.z/extentZ,a.x/extentX)+.42*Math.cos(a.x+2*a.z);
 anchors.sort((a,b)=>score(a)-score(b));
 function add(boat:T.Group,scale:number,radius:number,stop:Stop){
  const wake=new T.InstancedMesh(new T.SphereGeometry(1,6,4),m.sail,routes.has(boat)?40:16);
  wake.frustumCulled=false;scene.add(wake);
  const start={x:stop.x,z:stop.z,yaw:ships.length*2.4,speed:0};
  ships.push({boat,scale,radius,stop,frames:[start],age:0,delay:ships.length*.32,visits:0,wake});
 }
 for(const {root,vessel} of islands)if(vessel){
  const home=routes.get(vessel)![0]??root.position;
  add(vessel,root.scale.x,8.2*root.scale.x,{x:home.x,z:home.z,port:false});
  const ship=ships[ships.length-1];
  const next=routes.get(vessel)![1]??home;
  ship.frames=[{x:home.x,z:home.z,yaw:Math.atan2(next.x-home.x,next.z-home.z),speed:0}];
  ship.delay=0;
 }
 const count=Math.min(low?7:11,3+islands.length*2);
 const templates=new Map<string,T.Group>();
 for(let i=0;i<count;i++){
  const big=i===0||(i===3&&islands.length>2),flower=!big&&i%3===1;
  const radius=big?2.68:flower?2.11:1.51;
  const scale=big ? .76 : flower ? 2.65 : 2.46;
  const slot=anchors.find(a=>safe(a.x,a.z,radius+.85)&&ships.every(s=>Math.hypot(a.x-s.stop.x,a.z-s.stop.z)>radius+s.radius+3));
  if(!slot)continue;
  const key=big?'junk':flower?'flower':'canal';
  let model=templates.get(key);
  if(!model){
   model=big?junk(m):canalBoat(m,flower);
   batch(model);templates.set(key,model);
  }
  const boat=model.clone();boat.scale.setScalar(scale);scene.add(boat);
  add(boat,scale,radius,slot);
 }
 // Cache coast checks per draft on a half-unit lattice. Include half the
 // cell diagonal in the hull clearance when snapping a sample to the grid.
 const depths=new Map<number,Map<number,boolean>>();
 function channel(r:number):Water{
  let cache=depths.get(r);
  if(!cache){cache=new Map();depths.set(r,cache);}
  return (x,z)=>{
   const a=Math.round(2*x),b=Math.round(2*z),key=a+2048*b;
   let ok=cache.get(key);
   if(ok===undefined){ok=safe(a/2,b/2,r+.36);cache.set(key,ok);}
   return ok;
  };
 }
 function dispatch(s:Ship,index:number){
  const path=routes.get(s.boat);
  if(path){
   if(!path.length){s.delay=30;return;}
   const track=varyCircuit(path,(x,z)=>clearShore(x,z,s.radius+1));
   s.frames=sailLeg(track,s.visits++);
   const end=s.frames[s.frames.length-1];
   s.last=s.stop;s.stop={x:end.x,z:end.z,port:true};
   s.age=0;s.delay=(s.frames.length-1)*interval+5+Math.random()*10;
   return;
  }
  const start=s.frames[s.frames.length-1],water=channel(s.radius);
  const approach=(p:Stop):Point=>[p.x,p.z+(p.port?s.radius+1.25:0)];
  const from=approach(s.stop);
  const free=(p:Stop)=>p!==s.stop&&!ships.some(other=>other.stop===p)&&water(...approach(p));
  const rank=(p:Stop)=>distance(from,approach(p))+(p===s.last?100:0);
  const options=ports.filter(free).sort((a,b)=>rank(a)-rank(b));
  // Outbound runs rotate between offshore waypoints before seeking another berth.
  const outbound=s.visits>0&&s.stop.port&&(s.visits+index)%3===0;
  const offset=(index*7+s.visits*11)%Math.max(1,anchors.length);
  const holding=anchors.slice(offset).concat(anchors.slice(0,offset)).filter(p=>free(p)&&rank(p)>9);
  const outer=holding.filter(p=>Math.abs(p.x)>extentX*.87||Math.abs(p.z)>extentZ*.87);
  const candidates=outbound?[...outer.slice(0,2),...options,...holding]:[...options,...holding];
  for(const next of candidates.slice(0,7)){
   const half=([x,z]:Point):Point=>[x/2,z/2];
   const path=waterRoute(half(from),half(approach(next)),(x,z)=>water(2*x,2*z))?.map(([x,z]):Point=>[2*x,2*z]);
   if(!path)continue;
   const frames=passage(start,path,next,s.radius>2?3.4:2.75,s.radius);
   if(!frames||frames.some(f=>!outsideLane(f.x,f.z,s.radius))||ships.some(other=>other!==s&&conflict(frames,s.radius,other)))continue;
   s.last=s.stop;s.stop=next;s.frames=frames;s.age=0;s.visits++;
   s.delay=(frames.length-1)*interval+(next.port?(s.radius>2?15:8):3);
   return;
  }
  s.delay=3+index*.31;s.visits++;
 }
 function render(s:Ship,i:number,t:number,wind:Wind){
  const {boat,wake,scale,radius}=s;
  const {x,z,yaw,speed}=pose(s.frames,s.age);
  const library=routes.has(boat);
  const base=boat.parent!,k=base.scale.x;
  const length=2*radius/scale,period=2.3*Math.sqrt(length/.76);
  const bob=.55+.9*wind.at(x,z),tilt=bob*Math.sqrt(.76/length);
  const wave=(p:number,n:number)=>Math.sin(2*Math.PI*(t/(period*p)+n*(i+.5)*.271));
  boat.position.set((x-base.position.x)/k,.012*bob*scale*wave(1,1)/k,(z-base.position.z)/k);
  boat.rotation.set(.025*tilt*wave(.81,5.3),yaw,.045*tilt*wave(1.37,3.1),'YXZ');
  wake.visible=speed>.09;
  if(!wake.visible)return;
  for(let j=0;j<16;j++){
   const u=(j>>1)/8,p=pose(s.frames,s.age-1.8*u);
   const w=(j%2?1:-1)*radius*(library ? .092+.146*u : .17+.26*u);
   dot.position.set(p.x+w*Math.cos(p.yaw)-radius*.936*Math.sin(p.yaw),.026,p.z-w*Math.sin(p.yaw)-radius*.936*Math.cos(p.yaw));
   dot.rotation.y=p.yaw;
   const swell=library ? .35+.092*wave(.91,j) : .79;
   dot.scale.set(.053,.017,.18).multiplyScalar((1-u)**1.2*speed*Math.sqrt(Math.min(radius,4))*swell);
   dot.updateMatrix();wake.setMatrixAt(j,dot.matrix);
  }
  for(let j=16;j<wake.count;j++){
   const u=((j-16)>>1)/12;
   const along=radius*(.85-u*1.46);
   const across=(j%2?1:-1)*radius*(.194-.126*Math.abs(along/radius)**3+.009*wave(.62,j));
   dot.position.set(x+across*Math.cos(yaw)+along*Math.sin(yaw),.028,z-across*Math.sin(yaw)+along*Math.cos(yaw));
   dot.rotation.y=yaw;
   dot.scale.set(.029,.012,.097).multiplyScalar(Math.min(2.6,speed)*(.83-.44*u)*(.8+.2*wave(.74,j)));
   dot.updateMatrix();wake.setMatrixAt(j,dot.matrix);
  }
  wake.instanceMatrix.needsUpdate=true;
 }
 return (t:number,dt:number,wind:Wind)=>{
  if(dt>0){
   for(const s of ships){s.age+=dt;s.delay-=dt;}
   const i=ships.findIndex(s=>s.delay<=0);
   if(i>=0)dispatch(ships[i],i);
  }
  ships.forEach((s,i)=>render(s,i,t,wind));
  return ships;
 };
}
