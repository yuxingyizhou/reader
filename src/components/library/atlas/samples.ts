import * as T from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import type {Palette} from './surfaces';

function drop(node:T.Object3D){
 node.removeFromParent();
 node.traverse(o=>{
  if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}
 });
}

// Build a local walk surface once, rather than raycasting the karst on every frame.
function elevation(scene:T.Group){
 const stride=181,cells=new Float32Array(stride*stride);
 const cell=(n:number)=>Math.max(1,Math.min(stride-2,Math.round(n*20)+90));
 scene.updateMatrixWorld(true);
 const v=new T.Vector3();
 scene.traverse(o=>{
  if(!(o instanceof T.Mesh))return;
  const points=o.geometry.attributes.position;
  for(let i=0;i<points.count;i++){
   v.fromBufferAttribute(points,i).applyMatrix4(o.matrixWorld);
   const k=cell(v.x)+stride*cell(v.z);
   for(let j=-1;j<=1;j++)for(let l=-1;l<=1;l++){
    const p=k+j*stride+l;
    cells[p]=Math.max(cells[p],v.y);
   }
  }
 });
 return (x:number,z:number)=>cells[cell(x)+stride*cell(z)];
}

function spring(root:T.Group,m:Palette){
 const petals=new T.InstancedMesh(new T.SphereGeometry(1,5,3),new T.MeshStandardMaterial({color:0xffc0d6,roughness:.94}),92);
 const spray=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
  transparent:true,depthWrite:false,side:T.DoubleSide,
  vertexShader:`varying vec2 p;void main(){p=uv-.5;vec4 c=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
   c.xy+=position.xy*length(modelViewMatrix[0].xyz)*length(instanceMatrix[0].xyz);gl_Position=projectionMatrix*c;}`,
  fragmentShader:`varying vec2 p;void main(){gl_FragColor=vec4(.77,.91,.95,.097*(1.-smoothstep(.02,.49,length(p))));}`
 }),48);
 root.add(petals,spray);
 const dot=new T.Object3D();
 for(const cloud of [petals,spray]){
  cloud.instanceMatrix.setUsage(T.DynamicDrawUsage);
  cloud.boundingSphere=new T.Sphere(new T.Vector3(0,1,0),4.5);
 }
 return (time:number,visible:boolean)=>{
  petals.visible=spray.visible=visible;
  if(!visible)return;
  for(let i=0;i<petals.count;i++){
   const u=(i*.618+time*(.118+.027*Math.cos(i)))%1;
   dot.position.set((i%2?1:-1)*(1.46+.84*Math.cos(7*i))+.22*Math.sin(time+i)+m.breeze.value.x*u*.31,
    .18+(1-u)*1.04,.94+.81*Math.sin(i*17)+u*.36);
   dot.rotation.set(time+i,i,2*time+i);dot.scale.set(.016,.004,.009);
   dot.updateMatrix();petals.setMatrixAt(i,dot.matrix);
  }
  for(let i=0;i<spray.count;i++){
   const u=(time*.57+i*.381)%1;
   const x=i%2?.324:.089,z=i%2?-.237:-.783;
   dot.position.set(x+.174*Math.sin(i*13+time*.3),(.144+(i%2?0:.35))+.169*u,z+.107*u);
   dot.scale.setScalar(.291*Math.sin(Math.PI*u));dot.updateMatrix();spray.setMatrixAt(i,dot.matrix);
  }
  petals.instanceMatrix.needsUpdate=spray.instanceMatrix.needsUpdate=true;
 };
}

export function sample(root:T.Group,parent:T.Group,id:'karst'|'bookshop'|'academy'|'library-ship',fallback:T.Group,m:Palette,invalidate:()=>void){
 const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
 let far:T.Group|undefined,fine:T.Group|undefined,focused=false,requested=false;
 let height:ReturnType<typeof elevation>|undefined;
 const lamps:T.MeshStandardMaterial[]=[];
 const closeParts:T.Mesh[]=[];
 const localBounds=new T.Box3();
 function visibility(){
  if(far)far.visible=!focused||!fine;
  if(fine)fine.visible=focused||!far;
 }
 const flow={value:0};
 const drift=id==='karst'?spring(root,m):undefined;
 function request(full:boolean){
  loader.load('/atlas/'+id+(full?'':'-low')+'.glb',({scene})=>{
   if(!root.parent){drop(scene);return;}
   const rock=m.rock;
   const surfaces:Record<string,T.MeshStandardMaterial>={DetailOak:m.wood,Bluff:m.land,Slab:m.rock,Bark:m.wood,Walnut:m.wood,Tile:m.ink,Brass:m.gold,Shingle:m.sand,Awning:m.sail,Meadow:m.land};
   scene.traverse(o=>{
    if(!(o instanceof T.Mesh))return;
    o.castShadow=o.receiveShadow=true;
    const mat:T.MeshStandardMaterial=o.material;
    const foliage=['DetailFern','Bloom','Leaf','Pine','Lime','Gold','Rose','Blush','Snow'].includes(mat.name);
    const base=foliage?m.trees[1]:surfaces[mat.name]??rock;
    mat.onBeforeCompile=base.onBeforeCompile;
    mat.customProgramCacheKey=base.customProgramCacheKey;
    mat.map=base.map;mat.normalMap=base.normalMap;mat.roughnessMap=base.roughnessMap;
    const timber=base===m.wood,slate=base===m.ink;
    mat.normalScale.setScalar(foliage ? .19 : timber ? .39 : slate ? .74 : .52);
    if(mat.name!=='Brass')mat.roughness=foliage ? .91 : timber ? .78 : slate ? .66 : .96;
    if(mat.name==='Awning'||mat.name==='DetailFern'||mat.name==='Slab'||mat.name==='Ashlar')mat.side=T.DoubleSide;
    if(mat.name==='Brass')mat.metalnessMap=m.gold.metalnessMap;
    if(mat.name.startsWith('Detail'))closeParts.push(o);
    if(mat.name==='Bloom'){
     mat.side=T.DoubleSide;
     o.visible=false;
     const mask=new T.TextureLoader().load('/atlas/bloom.png',()=>{
      if(!root.parent)return;
      mat.alphaMap=mask;mat.alphaTest=.4;mat.needsUpdate=true;o.visible=true;invalidate();
     });
     mat.addEventListener('dispose',()=>mask.dispose());
    }
    if(mat.name==='Limestone'||mat.name==='Shingle'||mat.name==='Bluff'){
     const prepare=base.onBeforeCompile;
     mat.customProgramCacheKey=()=>'atlas-terrain-'+base.customProgramCacheKey();
     mat.onBeforeCompile=(s,r)=>{
      prepare.call(mat,s,r);
      const header='varying vec3 localPoint, localSlope;\n';
      s.vertexShader=header+s.vertexShader.replace('#include <begin_vertex>',`
       #include <begin_vertex>
       localPoint=position;
       localSlope=normal;
      `);
      s.fragmentShader=header+s.fragmentShader.replace('#include <map_fragment>',`
       vec3 w=pow(abs(normalize(localSlope)),vec3(4.));
       w/=max(dot(w,vec3(1.)),.001);
       vec3 p=localPoint*2.6;
       vec3 stone=texture2D(map,p.zy).rgb*w.x+texture2D(map,p.xz).rgb*w.y+texture2D(map,p.xy).rgb*w.z;
       float seam=sin(52.*p.y+3.*sin(p.x*2.+p.z)+p.x*3.);
       float damp=1.-smoothstep(.035,.31,localPoint.y);
       float exposure=1.-w.y;
       diffuseColor.rgb*=stone*(1.-.17*damp-.19*exposure*smoothstep(.84,1.,seam));
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.115,.175,.05),.34*damp*w.y);
      `);
     };
    }
    if(id==='library-ship'&&mat.name==='Awning'){
     mat.customProgramCacheKey=()=>'atlas-canvas';
     mat.onBeforeCompile=(s,r)=>{
      base.onBeforeCompile.call(mat,s,r);
      s.vertexShader=s.vertexShader.replace('#include <project_vertex>',`
       transformed.xz+=breeze*.024*sin(clock*1.37+position.y*3.)*smoothstep(3.6,5.,position.y);
       #include <project_vertex>`);
     };
    }
    if(mat.name==='Lantern')lamps.push(mat);
    if(mat.name==='Channel'){
     mat.customProgramCacheKey=()=>'karst-water';
     mat.side=T.DoubleSide;mat.roughness=.24;o.castShadow=false;
     mat.onBeforeCompile=s=>{
      s.uniforms.flow=flow;
      s.fragmentShader='uniform float flow;\n'+s.fragmentShader.replace('#include <color_fragment>',`
       #include <color_fragment>
       float z=vMapUv.x,x=vMapUv.y;
       float fall=1.-smoothstep(.045,.198,min(min(abs(z+1.49),abs(z+.944)),min(abs(z+.392),abs(z-.87))));
       float bend=x-.068-.32*sin(2.93*z+1.17)+.158*z+.258*smoothstep(1.32,1.87,z);
       float strands=sin(bend*92.+3.*sin(27.*x+z*6.-flow)+sin(16.*z-flow*2.3));
       float riffle=sin(z*37.-flow*4.2+sin(x*13.+z*9.)+sin(x*31.-flow*1.6)+3.*sin(z*13.+x*27.));
       float impact=min(min(abs(z+1.36),abs(z+.78)),min(abs(z+.235),abs(z-.948)));
       float bubbles=(1.-smoothstep(.014,.113,impact))*(.36+.3*riffle+.19*strands);
       float froth=fall*(.46+.23*strands+.21*riffle+.12*sin(bend*37.));
       diffuseColor.rgb*=.62+.31*smoothstep(.1,.6,abs(bend))+.07*riffle;
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.76,.94,.91),clamp(froth+bubbles,0.,.97));`);
     };
    }
   });
   if(id==='karst'||id==='academy'){if(full||!fine)height=elevation(scene);}
   else if(id==='bookshop'){
    const board=document.createElement('canvas');board.width=512;board.height=80;
    const ctx=board.getContext('2d')!;
    ctx.font='bold 64px SimSun,serif';ctx.fillStyle='#ffe5a1';ctx.textAlign='center';
    ctx.fillText('海  岸  书  局',256,62);
    const map=new T.CanvasTexture(board);map.colorSpace=T.SRGBColorSpace;
    const mat=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false});
    mat.addEventListener('dispose',()=>map.dispose());
    const plate=new T.Mesh(new T.PlaneGeometry(.623,.096),mat);
    plate.scale.setScalar(.83);plate.position.set(1.12,.635+.683*.83,-.19+.552*.83);scene.add(plate);
   }
   if(full&&id==='bookshop'){
    const board=document.createElement('canvas');board.width=96;board.height=384;
    const ctx=board.getContext('2d')!;
    ctx.fillStyle='#513426';ctx.fillRect(0,0,96,384);
    ctx.font='bold 72px SimSun,serif';ctx.fillStyle='#ffdfa0';ctx.textAlign='center';
    Array.from('鉛印工坊').forEach((c,i)=>ctx.fillText(c,48,80+i*92));
    const map=new T.CanvasTexture(board);map.colorSpace=T.SRGBColorSpace;
    const mat=new T.MeshStandardMaterial({map,side:T.DoubleSide});
    mat.addEventListener('dispose',()=>map.dispose());
    const sign=new T.Mesh(new T.BoxGeometry(.112,.448,.024),mat);
    sign.position.set(-1.876,1.056,-.609);scene.add(sign);closeParts.push(sign);
   }
   if(id==='library-ship')localBounds.union(new T.Box3().setFromObject(scene));
   if(!far&&!fine)drop(fallback);
   if(full)fine=scene;else far=scene;
   visibility();
   parent.add(scene);invalidate();
  },undefined,()=>{ /* Retain the previous mesh on an unavailable asset. */ });
 }
 request(false);
 return {
  ground:(x:number,z:number)=>height?.(x,z),
  localBounds,
  update(time:number,focus:boolean,near:boolean){
   for(const part of closeParts)part.visible=near;
   flow.value=time;drift?.(time,focus);
   if(focused!==focus){focused=focus;visibility();}
   for(const lamp of lamps)lamp.emissiveIntensity=.14+m.window.emissiveIntensity*.67;
   if(focus&&!requested){requested=true;request(true);}
  }
 };
}
