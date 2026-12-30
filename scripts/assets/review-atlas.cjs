const {chromium}=require('playwright');
(async()=>{
const b=await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']});
try{
const p=await b.newPage({viewport:{width:800,height:550}});
p.on('pageerror',e=>console.log(e.message));
await p.route('http://test.local/**',r=>{
 const path=new URL(r.request().url()).pathname.slice(1);
 return path?r.fulfill({path,contentType:path.endsWith('.png')?'image/png':path.endsWith('.js')?'text/javascript':'model/gltf-binary'}):r.fulfill({contentType:'text/html',body:'<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>'})
});
await p.goto('http://test.local/');
for(const [name,target,offset] of [['academy',[-1.86,1.28,-.7],[.72,.21,1.68]],['karst',[1.65,.46,1.32],[.41,.43,1.93]],['library-ship',[0,1.72,2],[13,3,5]]]){
await p.evaluate(async({name,target,offset})=>{
const T=await import('three'),{GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js'),{MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js')
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(800,550);r.toneMapping=T.ACESFilmicToneMapping;r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;document.body.replaceChildren(r.domElement)
const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,800/550,.01,100);
scene.background=new T.Color(0x31748b);const g=(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/public/atlas/'+name+'.glb')).scene;
const mask=await new T.TextureLoader().loadAsync('/public/atlas/bloom.png');g.traverse(m=>{if(m.isMesh){if(m.material.name==='Bloom'){m.material.alphaMap=mask;m.material.alphaTest=.4}m.castShadow=m.receiveShadow=true;m.material.side=T.DoubleSide}})
const sun=new T.DirectionalLight(0xffe2bd,2.7);sun.position.set(-8,11,7);sun.castShadow=true;const a=name==='library-ship'?11:4;Object.assign(sun.shadow.camera,{left:-a,right:a,top:a,bottom:-a});sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.004;scene.add(g,sun,new T.HemisphereLight(0xe1efff,0xffdfbb,1.15));camera.position.set(...target).add(new T.Vector3(...offset));camera.lookAt(...target);r.render(scene,camera)
},{name,target,offset});await p.screenshot({path:'../detail'+(process.argv[2]||'42')+'-'+name+'.png'})
}
}finally{await b.close()}
})()
