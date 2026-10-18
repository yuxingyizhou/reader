import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export const amberVariants=['#465a46','#596070','#815344','#666044'];

/** One studio, one specimen. No external textures or animation loop. */
export function createAmberStudio(canvas:HTMLCanvasElement,variant=0){
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'});
 renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
 renderer.transmissionResolutionScale=.85;
 const scene=new THREE.Scene();scene.background=new THREE.Color('#faf6ed');
 const camera=new THREE.PerspectiveCamera(33,1,.1,30);camera.position.set(0,1.0,7.5);camera.lookAt(0,-.05,0);
 const environment=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer),env=pmrem.fromScene(environment,.04);
 scene.environment=env.texture;scene.environmentIntensity=.75;environment.dispose();pmrem.dispose();
 const specimen=new THREE.Group();scene.add(specimen);
 const geometry=new THREE.SphereGeometry(1,80,64),p=geometry.attributes.position;
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
  const bulge=1+.06*Math.sin(y*3+x*2)+.035*Math.cos(z*4-y*2);
  p.setXYZ(i,(x*1.22+.07*y*y-.04)*bulge,y*1.47*bulge,z*.83*bulge);
 }
 geometry.computeVertexNormals();
 const shell=new THREE.Mesh(geometry,new THREE.MeshPhysicalMaterial({color:'#fff4dc',metalness:0,roughness:.10,transmission:1,thickness:1.35,ior:1.46,attenuationColor:new THREE.Color('#d78b1c'),attenuationDistance:1.3,envMapIntensity:.9,clearcoat:.18,clearcoatRoughness:.16}));
 shell.rotation.z=-.12;specimen.add(shell);

 const book=new THREE.Group();book.rotation.set(-.08,-.24,-.19);book.position.set(-.02,-.03,.12);book.scale.setScalar(.87);specimen.add(book);
 const cover=new THREE.MeshStandardMaterial({color:amberVariants[variant%4],roughness:.8});
 const pages=new THREE.MeshStandardMaterial({color:'#f4e8c9',roughness:.95});
 const gold=new THREE.MeshStandardMaterial({color:'#c9a465',roughness:.48,metalness:.3});
 function box(w:number,h:number,d:number,mat:THREE.Material,x=0,y=0,z=0,r=.015){const m=new THREE.Mesh(new RoundedBoxGeometry(w,h,d,2,r),mat);m.position.set(x,y,z);book.add(m);return m;}
 box(.70,1.02,.205,pages,.025,0,0);
 box(.79,1.12,.045,cover,0,0,.137);box(.79,1.12,.045,cover,0,0,-.137);box(.055,1.12,.30,cover,-.375,0,0);
 // Raised cloth border and an embossed sprig; separate covers/page block remain readable from the side.
 for(const y of [-.46,.46])box(.59,.009,.006,gold,0,y,.163,.003);
 for(const x of [-.30,.30])box(.009,.92,.006,gold,x,0,.163,.003);
 const stem=new THREE.Mesh(new THREE.CylinderGeometry(.005,.005,.33,6),gold);stem.position.set(0,.03,.169);stem.rotation.z=-.22;book.add(stem);
 for(let i=0;i<5;i++){const leaf=new THREE.Mesh(new THREE.SphereGeometry(1,12,8),gold);const side=i%2?1:-1;leaf.scale.set(.055,.025,.004);leaf.position.set(side*.039,-.09+i*.06,.17);leaf.rotation.z=side*.5;book.add(leaf);}
 const pageEdges=[new THREE.MeshStandardMaterial({color:'#d5c5a3',roughness:1}),new THREE.MeshStandardMaterial({color:'#eadbbd',roughness:1})];
 for(let i=0;i<15;i++)box(.002,.95,.002,pageEdges[i%3?0:1],.378,0,-.089+i*.012,.001);
 box(.13,.012,.007,gold,0,-.33,.165,.002);box(.23,.009,.007,gold,0,-.28,.165,.002);

 // Sparse opaque inclusions render correctly in the transmission capture.
 const fleckMaterial=new THREE.MeshStandardMaterial({color:'#976327',roughness:.9});
 for(let i=0;i<22;i++){
  const a=i*2.39996,r=.57+(i%4)*.09,y=Math.sin(i*4.1)*.94;
  const fleck=new THREE.Mesh(new THREE.SphereGeometry(1,6,4),fleckMaterial);
  fleck.position.set(Math.cos(a)*r,y,Math.sin(a)*.32);fleck.scale.set(.008+(i%3)*.004,.014+(i%4)*.006,.006);fleck.rotation.z=a;specimen.add(fleck);
 }
 const fiberMaterial=new THREE.MeshStandardMaterial({color:'#bf8b44',roughness:.85});
 for(let i=0;i<3;i++){
  const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(-.77+i*.62,-.7+i*.36,-.06),new THREE.Vector3(-.68+i*.58,-.57+i*.32,.04),new THREE.Vector3(-.74+i*.61,-.43+i*.31,-.04)]);
  specimen.add(new THREE.Mesh(new THREE.TubeGeometry(curve,12,.003,3,false),fiberMaterial));
 }
 // Bake opaque inclusion parts by material: one book/fleck draw per material rather than one per page or speck.
 specimen.updateMatrixWorld(true);
 const batches=new Map<THREE.Material,THREE.Mesh[]>();
 specimen.traverse(o=>{if(o instanceof THREE.Mesh&&o!==shell&&!Array.isArray(o.material)){const batch=batches.get(o.material)||[];batch.push(o);batches.set(o.material,batch);}});
 for(const [material,meshes] of batches){
  const transformed=meshes.map(m=>(m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone()).applyMatrix4(m.matrixWorld));
  const merged=mergeGeometries(transformed);for(const g of transformed)g.dispose();
  if(merged){for(const mesh of meshes){mesh.removeFromParent();mesh.geometry.dispose();}specimen.add(new THREE.Mesh(merged,material));}
 }
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshBasicMaterial({color:'#faf6ed',toneMapped:false}));floor.rotation.x=-Math.PI/2;floor.position.y=-1.62;scene.add(floor);
 // A soft procedural contact shadow avoids sharp glass silhouettes.
 const shadowCanvas=document.createElement('canvas');shadowCanvas.width=shadowCanvas.height=128;const ctx=shadowCanvas.getContext('2d')!;
 const gradient=ctx.createRadialGradient(64,64,4,64,64,62);gradient.addColorStop(0,'rgba(87,50,10,.20)');gradient.addColorStop(.45,'rgba(87,50,10,.09)');gradient.addColorStop(1,'rgba(87,50,10,0)');ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
 const shadowTexture=new THREE.CanvasTexture(shadowCanvas);const shadow=new THREE.Mesh(new THREE.PlaneGeometry(3.7,2.6),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false,toneMapped:false}));shadow.rotation.x=-Math.PI/2;shadow.position.set(0,-1.61,0);scene.add(shadow);
 const key=new THREE.DirectionalLight('#fff7e3',3.2);key.position.set(-3,5,5);scene.add(key);
 const fill=new THREE.DirectionalLight('#ffffff',1.4);fill.position.set(4,2,-3);scene.add(fill);
 let frames=0,disposed=false;
 function render(yaw=-.18,pitch=.08){if(disposed)return;specimen.rotation.set(pitch,yaw,0);renderer.render(scene,camera);frames++;}
 function resize(width:number,height:number,dpr=1){if(disposed||width<=0||height<=0)return;renderer.setPixelRatio(Math.min(dpr,1.5));renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();}
 function metrics(){const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),arrays=new Set<ArrayBufferLike>();let bytes=0;scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material)for(const mat of Array.isArray(m.material)?m.material:[m.material])materials.add(mat);});for(const g of geometries)for(const attr of [...Object.values(g.attributes),g.index].filter(Boolean)){const a=(attr as THREE.BufferAttribute).array;if(a&&!arrays.has(a.buffer)){arrays.add(a.buffer);bytes+=a.byteLength;}}return {frames,geometries:geometries.size,materials:materials.size,geometryBytes:bytes,textures:renderer.info.memory.textures,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles};}
 function dispose(){if(disposed)return;disposed=true;const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material)for(const mat of Array.isArray(m.material)?m.material:[m.material])materials.add(mat);});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();shadowTexture.dispose();env.dispose();renderer.dispose();renderer.forceContextLoss();scene.clear();}
 return {render,resize,dispose,metrics,renderer};
}
