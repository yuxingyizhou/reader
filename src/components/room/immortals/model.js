import * as T from 'three'
export const tau=Math.PI*2,V=(...v)=>new T.Vector3(...v),up=V(0,1,0)
export const wood=0x884321,dark=0x542e25,oak=0xb96832,gold=0xedb556,jade=0x286561,paper=0xffebbe
export function grid(nx,ny,point){
 const g=new T.BufferGeometry(),coords=[],indices=[]
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
  coords.push(...point(i/nx,j/ny))
  const k=j*(nx+1)+i
  if(i&&j)indices.push(k-nx-2,k-1,k,k,k-nx-1,k-nx-2)
 }
 g.setAttribute('position',new T.Float32BufferAttribute(coords,3))
 g.setIndex(indices);g.computeVertexNormals();return g
}

export function model(scene,seed){
 let state=seed*91+496
 const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
 const r=(a,b)=>a+(b-a)*rand(),pick=a=>a[Math.floor(rand()*a.length)]
 const time={value:0},batches=new Map(),tmp=new T.Object3D()
 const geos={box:new T.BoxGeometry(),rod:new T.CylinderGeometry(1,1,1,10),twig:new T.CylinderGeometry(.55,1,1,7),
  orb:new T.SphereGeometry(1,9,6),bud:new T.IcosahedronGeometry(1),leaf:new T.OctahedronGeometry(1),
  tile:new T.CylinderGeometry(1,1,1,7),ring:new T.TorusGeometry(1,.07,8,48)}
 const plain=new T.MeshLambertMaterial({side:T.DoubleSide})
 const wind=plain.clone(),lit=new T.MeshBasicMaterial(),brass=new T.MeshStandardMaterial({roughness:.48,metalness:.38})
 wind.onBeforeCompile=s=>{
  s.uniforms.t=time
  s.vertexShader='uniform float t;\n'+s.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\n transformed.x+=sin(t*1.2+instanceMatrix[3].x+instanceMatrix[3].z)*.13*position.y;')
 }
 const shade=new T.MeshToonMaterial({side:T.DoubleSide})
 const ramp=new T.DataTexture(new Uint8Array([77,124,153,180,205,220,235,255]),8,1,T.RedFormat)
 ramp.needsUpdate=true;shade.gradientMap=ramp
 function put(kind,x,y,z,w,h,d,c,rot,mat=plain){
  const geo=geos[kind]||kind,key=geo.uuid+mat.uuid
  if(!batches.has(key))batches.set(key,{geo,mat,items:[]})
  tmp.position.set(x,y,z);tmp.scale.set(w,h,d)
  if(rot?.isQuaternion)tmp.quaternion.copy(rot)
  else tmp.rotation.set(...(rot||[0,0,0]))
  tmp.updateMatrix()
  batches.get(key).items.push([tmp.matrix.clone(),c])
 }
 function flush(){
  for(const {geo,mat,items} of batches.values()){
   const mesh=new T.InstancedMesh(geo,mat,items.length)
   items.forEach(([m,col],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,new T.Color(col))})
   mesh.castShadow=mat!==lit&&mat!==wind;mesh.receiveShadow=true;scene.add(mesh)
  }
  batches.clear()
 }
 const box=(...a)=>put('box',...a),orb=(...a)=>put('orb',...a)
 const post=(x,y,z,r,h,c,mat)=>put('rod',x,y,z,r,h,r,c,null,mat)
 function line(a,b,rad,c,kind='rod',mat){
  const p=V(...a),v=V(...b).sub(p),mid=p.addScaledVector(v,.5)
  put(kind,...mid.toArray(),rad,v.length()+.006,rad,c,new T.Quaternion().setFromUnitVectors(up,v.normalize()),mat)
 }
 function curve(points,size,col,kind='rod',steps=9){
  const pts=new T.CatmullRomCurve3(points.map(p=>V(...p))).getPoints(steps)
  for(let i=1;i<pts.length;i++)line(pts[i-1].toArray(),pts[i].toArray(),size,col,kind)
 }
 function mesh(geo,material,x=0,y=0,z=0){
  const obj=new T.Mesh(geo,material);scene.add(obj);obj.position.set(x,y,z);return obj
 }
 function texture(w,h,paint){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  paint(canvas.getContext('2d'),w,h)
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;return tex
 }
 const soft=texture(128,128,ctx=>{
  const g=ctx.createRadialGradient(64,64,0,64,64,64)
  g.addColorStop(0,'white');g.addColorStop(.45,'#ffffff68');g.addColorStop(1,'#ffffff00')
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128)
 })
 const aoMat=new T.MeshBasicMaterial({map:soft,transparent:true,depthWrite:false,opacity:.5})
 const plane=new T.PlaneGeometry()
 function ao(x,y,z,w,d){put(plane,x,y+.008,z,w,d,1,0x39251a,[-Math.PI/2,0,0],aoMat)}
 const motion=[]
 function mist(x,y,z,w,h,color,alpha,glow=false){
  const obj=new T.Sprite(new T.SpriteMaterial({map:soft,transparent:true,opacity:alpha,color,depthWrite:false,blending:glow?T.AdditiveBlending:T.NormalBlending}))
  obj.position.set(x,y,z);obj.scale.set(w,h,1);scene.add(obj);return obj
 }
 return {scene,r,pick,time,put,box,post,orb,line,curve,mesh,flush,shade,wind,lit,brass,texture,ao,mist,motion}
}
