import * as T from 'three';

type Kind='tile'|'wood'|'stone'|'sand'|'leaf'|'canvas'|'bronze'|'meadow';
export const tau=Math.PI*2;
export function random(seed:number){
 return ()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
}

// Periodic relief in material coordinates. ORM uses G for roughness and B for metal.
function relief(kind:Kind){
 const n=128,rand=random(255),height=new Float32Array(n*n);
 const maps=[0,1,2].map(()=>new Uint8Array(n*n*4));
 for(let i=0;i<n*n;i++){
  const u=(i%n)/n*tau,v=Math.floor(i/n)/n*tau;
  const grain=rand(),strata=Math.sin(4*v+Math.sin(3*u)+.4*Math.cos(7*u));
  switch(kind){
   case 'tile': height[i]=.3*Math.cos(8*u)+(v*6/tau%1)*.58;break;
   case 'wood': height[i]=.24*Math.sin(14*v+strata*2)+grain*.12+.2;break;
   case 'sand': height[i]=grain*.19+.06*strata;break;
   case 'stone': height[i]=grain*.18+strata*.16+.24*Math.sin(5*u+strata);break;
   case 'leaf': height[i]=Math.abs(Math.cos(4*u+strata))*.4+grain*.22;break;
   case 'meadow': height[i]=grain*.4+.27*strata+.15*Math.sin(6*u);break;
   case 'canvas': height[i]=Math.cos(u*32)*Math.cos(v*32)*.14;break;
   case 'bronze': height[i]=grain*.04;break;
  }
 }
 for(let i=0;i<n*n;i++){
  const h=height[i],c=Math.min(255,215+h*51);
  const normal=new T.Vector3(h-height[i%128===127?i-127:i+1],h-height[(i+n)%height.length],.75).normalize();
  maps[0].set([c,c,c,255],4*i);
  maps[1].set([128+normal.x*126,128+normal.y*126,128+normal.z*126,255],4*i);
  maps[2].set([255,kind==='bronze'?85:Math.min(254,207+h*38),kind==='bronze'?226:0,255],4*i);
 }
 const [map,normalMap,orm]=maps.map((data,index)=>{
  const tex=new T.DataTexture(data,n,n);
  if(!index)tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.generateMipmaps=true;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;tex.needsUpdate=true;
  return tex;
 });
 return {map,normalMap,roughnessMap:orm,metalnessMap:orm};
}

import {cloudShader} from './weather';
export function palette(time:{value:number}){
 const banks=Array.from({length:3},()=>new T.Vector4(0,0,1,0)),breeze={value:new T.Vector2()};
 const wet={value:0},frost={value:0};
 const textures=new Map<Kind,ReturnType<typeof relief>>();
 function surface(kind:Kind,color:string){
  if(!textures.has(kind))textures.set(kind,relief(kind));
  const mat=new T.MeshStandardMaterial({...textures.get(kind),color,metalness:kind==='bronze'?1:0});
  const wind=kind==='leaf'||kind==='meadow';
  mat.customProgramCacheKey=()=>wind?'wind':'solid';
  mat.onBeforeCompile=s=>{
   Object.assign(s.uniforms,{clock:time,wet,frost,banks:{value:banks},breeze});
   s.vertexShader='uniform vec2 breeze; uniform float clock; varying vec3 atlasPos;\n'+s.vertexShader.replace('#include <project_vertex>',`
    vec4 world=vec4(transformed,1.);
    #ifdef USE_INSTANCING
     world=instanceMatrix*world;
    #endif
    atlasPos=(modelMatrix*world).xyz;
    ${wind?'transformed.xz+=breeze*.026*sin(clock*1.7+atlasPos.x*3.+atlasPos.z)*sin(clock*.83+atlasPos.y);':''}
    #include <project_vertex>`);
   s.fragmentShader=cloudShader+'uniform float clock,wet,frost; varying vec3 atlasPos;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
    float top=smoothstep(.18,.85,inverseTransformDirection(normal,viewMatrix).y);
    outgoingLight*=1.-wet*.18*top;
    outgoingLight=mix(outgoingLight,vec3(.85,.93,1.)*(.26+outgoingLight.g),top*frost*.83);
    outgoingLight*=1.-shadowCloud(atlasPos.xz);
    #include <opaque_fragment>`);
  };
  return mat;
 }
 const silk=surface('canvas','#ee6037');silk.emissive.set('#ff932f');
 const window=surface('bronze','#294959');window.emissive.set('#ffac48');
 const land=surface('meadow','white');land.vertexColors=true;
 const neon=surface('bronze','#58e9ff');neon.emissive.set('#16accd');neon.emissiveIntensity=1.7;
 const ink=surface('tile','#273945');ink.side=T.DoubleSide;
 const cascade=new T.MeshStandardMaterial({color:'#77dbe8',roughness:.22});
 cascade.onBeforeCompile=s=>{
  s.uniforms.clock=time;
  s.fragmentShader='uniform float clock;\n'+s.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   float flow=sin(vMapUv.x*24.-clock*5.+sin(vMapUv.y*6.28));
   diffuseColor.rgb+=.39*smoothstep(.42,1.,flow);
  `);
 };
 cascade.map=land.map;
 return {banks,breeze,wet,frost,land,silk,window,ink,neon,cascade,chrome:surface('bronze','#c4e9ef'),patina:surface('stone','#84a694'),
  red:surface('wood','#c53624'),blossoms:['#ffa0b5','#ffccdb','#f784aa'].map(c=>surface('leaf',c)),wall:surface('stone','#ffedcc'),rock:surface('stone','#a59a86'),tile:surface('tile','#da5532'),
  slate:surface('tile','#277681'),gold:surface('bronze','#ffc462'),wood:surface('wood','#814229'),
  sail:surface('canvas','#fff5d5'),sand:surface('sand','#ffe3a3'),
  trees:['#1a7153','#319856','#90c344','#ef983c','#fa9294'].map(c=>surface('leaf',c)),
  dispose(){textures.forEach(set=>new Set(Object.values(set)).forEach(t=>t.dispose()));}};
}
export type Palette=ReturnType<typeof palette>;
