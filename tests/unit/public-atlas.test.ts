import {expect,it,vi} from 'vitest';
import {Scene,MeshStandardMaterial,Vector3} from 'three';
import {groupBooks} from '../../src/components/library/atlas/regions';
import {daylight,sea} from '../../src/components/library/atlas/ocean';
import type {Palette} from '../../src/components/library/atlas/surfaces';

it('keeps six stable destinations while unclassified books retain their empty category',()=>{
 const books=['历史与传记',null,'山川','其它','文学'].map((category,i)=>({category,title:String(i),author:''}));
 const groups=new Map(groupBooks(books));
 expect([...groups.keys()]).toEqual(['文学','历史','其它','哲学','科学技术','自然地理']);
 expect(groups.get('历史')).toEqual([books[0]]);
 expect(groups.get('其它')).toEqual([books[1],books[2],books[3]]);
 expect(books[1].category).toBeNull();
 expect([...groups.values()].flat()).toHaveLength(books.length);
});

it('keeps ocean uniforms compatible when switching to a single remaining island',()=>{
 const time={value:0};
 const water=sea(time,[[0,0]],['文学'],[1],time,time,[]);
 const shader={uniforms:{} as Record<string,{value:Vector3[]}>,vertexShader:'',fragmentShader:''};
 water.material.onBeforeCompile(shader as never,null as never);
 const slots=shader.uniforms.islands.value;
 expect(slots).toHaveLength(6);
 expect(slots[0].z).toBeGreaterThanOrEqual(0);
 expect(slots.slice(1).every(s=>s.z<0)).toBe(true);
 water.material.dispose();
 water.geometry.dispose();
});

it('completes a day in 1800 scene seconds and lights windows at night',()=>{
 const scene=new Scene(),window=new MeshStandardMaterial();
 const step=daylight(scene,{window} as Palette,true);
 step(0);const noon=scene.environmentIntensity;
 expect(window.emissiveIntensity).toBe(0);
 step(900);expect(window.emissiveIntensity).toBeGreaterThan(2);
 expect(scene.environmentIntensity).toBeLessThan(noon);
 step(1800);expect(window.emissiveIntensity).toBe(0);
 expect(scene.environmentIntensity).toBeCloseTo(noon);
});

it('routes around land, shortcuts open water and refuses blocked ports',async()=>{
 const {waterRoute}=await import('../../src/components/library/atlas/voyage');
 const start:[number,number]=[-12,0],end:[number,number]=[12,0];
 expect(waterRoute(start,end,()=>true)).toEqual([start,end]);
 expect(waterRoute(start,end,()=>false)).toBeNull();
 const path=waterRoute(start,end,(x,z)=>Math.hypot(x,z)>5)!;
 expect(path.length).toBeGreaterThan(2);
 for(let i=1;i<path.length;i++){
  const [a,b]=path[i-1],[x,z]=path[i];
  for(let j=0;j<=100;j++)expect(Math.hypot(a+(x-a)*j/100,b+(z-b)*j/100)).toBeGreaterThan(4.99);
 }
});

it('keeps the six map targets separate after enlarging the terrain',async()=>{
 const {positions,scaleFor}=await import('../../src/components/library/atlas/controller');
 const {design}=await import('../../src/components/library/atlas/island');
 const islandScale=Math.max(...[0,1,2,3,4].map(scaleFor));
 expect(scaleFor(1)).toBe(7.5);
 expect(Math.min(...[0,1,2,3,4].map(scaleFor))).toBe(6);
 expect(['历史','文学','哲学','自然地理','科学技术','其它','未分类'].map(design)).toEqual([0,1,2,3,4,5,5]);
 for(let n=1;n<=6;n++){
  const points=positions(n);
  expect(points).toHaveLength(n);
  points.forEach(([x,z],i)=>points.slice(i+1).forEach(([a,b])=>{
   expect(Math.hypot(x-a,z-b)).toBeGreaterThan(2*4.18*islandScale);
  }));
 }
});

it('eases the literary paths onto level waterfront, middle and upper terraces',async()=>{
 const {literaryRise}=await import('../../src/components/library/atlas/streets');
 for(const [z,h] of [[.674,0],[.034,.19],[-1.6,.19],[-2.8,.801]]){
  expect(literaryRise(z)).toBeCloseTo(h,6);
  for(const sign of [-1,1])expect(Math.abs(literaryRise(z+sign*.001)-h)).toBeLessThan(.000003);
 }
 let h=0;
 for(let i=100;i>=-310;i--){
  const next=literaryRise(i/100);
  expect(next-h).toBeGreaterThanOrEqual(0);
  expect(next-h).toBeLessThan(.008);
  h=next;
 }
});

it('connects both banks, each house and the quay through a single street network',async()=>{
 const {streetPlan,bridgeZ,west,east}=await import('../../src/components/library/atlas/streets');
 for(let style=0;style<5;style++){
  const plan=streetPlan(style);
  const seen=new Set([String([west,bridgeZ]),String([east,bridgeZ])]);
  for(let i=0;i<plan.roads.length;i++){
   for(const [a,b] of plan.roads){
    if(seen.has(String(a)))seen.add(String(b));
    if(seen.has(String(b)))seen.add(String(a));
   }
  }
  for(const point of [...plan.roads.flat(),...plan.homes]){
   expect(seen.has(String(point))).toBe(true);
   expect(plan.distance(...point)).toBeLessThan(.0001);
  }
  if(style!==2)expect(seen.has(String(plan.quay))).toBe(true);
 }
});

it('slows at the quay, waits, turns and returns without moving during pause',async()=>{
 const {voyage}=await import('../../src/components/library/atlas/voyage');
 const move=voyage([[-30,-5],[0,-5]]);
 let state=move(0,.85);
 for(let i=0;i<1200&&state.wait===0;i++)state=move(.05,.85);
 expect(state.x).toBeCloseTo(0);
 expect(state.speed).toBe(0);
 expect(move(0,.85).wait).toBe(7);
 for(let i=0;i<200;i++)state=move(.05,.85);
 expect(state.x).toBeLessThan(-1);
 expect(state.z).toBeCloseTo(-5);
});

it('keeps a 30 minute day and allows independent fixed times',async()=>{
 const {solarTime}=await import('../../src/components/library/atlas/climate');
 expect(solarTime(0)).toBe(0);
 expect(solarTime(1800)).toBe(0);
 expect(solarTime(165*3.75)).toBe(450);
 expect(solarTime(247.5*3.75)).toBe(900);
 expect(solarTime(322.5*3.75)).toBe(1350);
 expect(solarTime(720,'night')).toBe(900);
 expect(solarTime(500,'day')).toBe(0);
});

it('transitions across weather spells, and retains the selected override',async()=>{
 const {atmosphere}=await import('../../src/components/library/atlas/climate');
 const {forecast,windField,season}=await import('../../src/components/library/atlas/weather');
 expect(forecast(0,'auto').kind).toBe('clear');
 const days=Array.from({length:2160},(_,i)=>forecast(i*10,'auto').kind);
 expect(new Set(days).size).toBe(7);
 expect(season(15000).weights[3]).toBe(1);
 expect(windField(10,.9).at(0,0)).toBeGreaterThan(windField(10,0).at(0,0));
 const step=atmosphere(new Scene(),true);
 expect(step(0,0,'snow',true,480).frost).toBe(1);
 const thaw=step(1,1,'clear',false,480);
 expect(thaw.frost).toBeLessThan(1);
 expect(thaw.frost).toBeGreaterThan(.9);
 expect(step(1,0,'storm',true,480).rain).toBe(1);
});

it('retains moonlight on clear nights and softens the key light in rain',()=>{
 const scene=new Scene(),window=new MeshStandardMaterial();
 const update=daylight(scene,{window} as Palette,true);
 update(900);
 expect(scene.environmentIntensity).toBeGreaterThan(.2);
 const light=scene.children.find(child=>child.type==='DirectionalLight') as import('three').DirectionalLight;
 const clear=light.intensity;
 expect(clear).toBeGreaterThan(.7);
 update(900,1);
 expect(light.intensity).toBeLessThan(clear);
});

it('sails both Jiangnan hulls on atlas terrain and freezes their transforms when paused',async()=>{
 const {island}=await import('../../src/components/library/atlas/island');
 const {fleet}=await import('../../src/components/library/atlas/voyage');
 const {windField}=await import('../../src/components/library/atlas/weather');
 const mat=new MeshStandardMaterial();
 const palette=new Proxy({} as Palette,{get:(_,key)=>key==='trees'||key==='blossoms'?Array(5).fill(mat):mat});
 const scene=new Scene();
 const port=island(0,0,palette,true,[],()=>{});
 port.root.scale.setScalar(3.3);
 const ferry=island(5,1,palette,true,[],()=>{});
 ferry.root.position.x=37;
 ferry.root.scale.setScalar(1.5);
 const tick=fleet(scene,[port,ferry],palette);
 const hull=scene.children.find(node=>node.type==='Group')!;
 expect(hull).toBeDefined();
 const wind=windField(1,0);
 tick(0,0,wind);
 const initial=hull.position.clone();
 for(let i=1;i<=600;i++){
  tick(i/10,.1,wind);
  expect(port.offshore!(hull.position.x/3.3,hull.position.z/3.3,.9/3.3)).toBe(true);
 }
 expect(hull.position.distanceTo(initial)).toBeGreaterThan(2);
 const x=ferry.vessel!.position.clone();
 tick(60,0,wind);
 expect(ferry.vessel!.position.equals(x)).toBe(true);
});

it('keeps cloud shadows in sync with the paused scene and responds to manual fog',async()=>{
 const {Vector3,Vector4}=await import('three');
 const {cloudBanks,windField,weatherTarget}=await import('../../src/components/library/atlas/weather');
 const banks=Array.from({length:3},()=>new Vector4());
 const draw=cloudBanks(new Scene(),banks);
 const eye=new Vector3(0,30,0),wind=windField(12,.4);
 draw(0,wind,.62,1,eye);
 const snapshot=banks.map(b=>b.clone());
 draw(0,wind,.62,1,eye);
 expect(banks).toEqual(snapshot);
 draw(.1,wind,.62,1,eye);
 expect(Math.abs(banks[1].x-snapshot[1].x)).toBeGreaterThan(0);
 expect(weatherTarget(0,'fog',0).fog).toBeCloseTo(.85);
});

it('shares ports without overlapping hulls or double booking the same berth',async()=>{
 const {island}=await import('../../src/components/library/atlas/island');
 const {positions,scaleFor}=await import('../../src/components/library/atlas/controller');
 const {fleet}=await import('../../src/components/library/atlas/voyage');
 const {windField}=await import('../../src/components/library/atlas/weather');
 const mat=new MeshStandardMaterial();
 const palette=new Proxy({} as Palette,{get:(_,key)=>key==='trees'||key==='blossoms'?Array(5).fill(mat):mat});
 const scene=new Scene();
 const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
 const models=await import('../../src/components/library/atlas/landmarks');
 const plaque=vi.spyOn(models,'monument').mockImplementation(()=>{});
 const loader=vi.spyOn(GLTFLoader.prototype,'load').mockImplementation(()=>{});
 const islands=positions(6).map(([x,z],i)=>{
  const style=[1,0,5,2,4,3][i];
  const land=island(style,i,palette,true,[],()=>{});
  land.root.scale.setScalar(scaleFor(style));land.root.position.set(x,0,z);
  scene.add(land.root);return land;
 });
 loader.mockRestore();plaque.mockRestore();
 const tick=fleet(scene,islands,palette);
 const wind=windField(5,.4);
 const ships=tick(0,0,wind);
 const {sailingBounds}=await import('../../src/components/library/atlas/voyage');
 const library=islands[2];
 expect(library.root.children).toEqual([library.vessel]);
 const bounds=sailingBounds(library.root);
 let west=Infinity,east=-Infinity,berths=0;
 const departed=new Set();
 const calls=ships.map(()=>new Set());
 const coords=ships.map(()=>new Vector3());
 let closest=Infinity;
 for(let n=1;n<=1800;n++){
  tick(n*.25,.25,wind);
  const reserved=new Set();
  for(const [i,s] of ships.entries()){
   s.boat.getWorldPosition(coords[i]);
   if(i===0){
    const {x,z}=coords[i];
    west=Math.min(x,west);east=Math.max(x,east);
    if(!bounds.containsPoint(coords[i]))throw Error('outside overview');
    for(const land of islands){
     if(land.vessel)continue;
     const k=land.root.scale.x;
     if(!land.offshore!((x-land.root.position.x)/k,(z-land.root.position.z)/k,s.radius/k))throw Error('library ship ran aground');
    }
    if(s.age>(s.frames.length-1)*.5&&s.wake.visible)throw Error('wake at anchor');
   }else if(s.stop.port&&s.age>(s.frames.length-1)*.5){
    berths++;
    if(Math.abs(Math.cos(s.boat.rotation.y))>.001)throw Error('misaligned berth');
   }
   for(let j=0;j<i;j++)closest=Math.min(closest,coords[i].distanceTo(coords[j])-s.radius-ships[j].radius);
   if(s.last?.port&&s.age>8)departed.add(i);
   if(!s.stop.port)continue;
   if(reserved.has(s.stop))throw Error('duplicate berth');
   reserved.add(s.stop);
   if(s.age>=(s.frames.length-1)*.5)calls[i].add(s.stop);
  }
 }
 expect(ships).toHaveLength(12);
 expect(berths).toBeGreaterThan(0);
 expect(west).toBeLessThan(-15);
 expect(east).toBeGreaterThan(95);
 expect(east).toBeLessThan(115);
 expect(departed.size).toBeGreaterThan(5);
 expect(ships.every(s=>s.visits>0)).toBe(true);
 expect(closest).toBeGreaterThan(0);
 expect(calls[0].size).toBeGreaterThan(1);
 expect(calls.filter(c=>c.size).length).toBeGreaterThan(5);
});

it('routes the covered ferry through both stone arches in both directions',async()=>{
 const {ferryPose}=await import('../../src/components/library/atlas/town');
 const {riverX,bridgeZ}=await import('../../src/components/library/atlas/streets');
 const {canalBoat}=await import('../../src/components/library/atlas/boats');
 const {Box3}=await import('three');
 const mat=new MeshStandardMaterial();
 const hull=canalBoat(new Proxy({} as Palette,{get:()=>mat}),false);
 const box=new Box3().setFromObject(hull);
 const size=box.getSize(new Vector3()).multiplyScalar(.53);
 // The inner cubic arch stays above .44 throughout the central .52.
 expect(box.max.y*.53+.03).toBeLessThan(.44);
 for(const bridge of [bridgeZ,-.82]){
  let passes=0;
  for(let i=1;i<=4600;i++){
   const {x,z,yaw}=ferryPose(i/100);
   if((z-bridge)*(ferryPose((i-1)/100).z-bridge)<0)passes++;
   if(Math.abs(z-bridge)>.49)continue;
   const outer=Math.abs(x-riverX)+size.z*.5*Math.abs(Math.sin(yaw))+size.x*.5;
   expect(outer).toBeLessThan(.26);
  }
  expect(passes).toBe(2);
 }
});
