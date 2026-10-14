// Render actual room models and production CSS; never call a production API.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const html = `<!doctype html><html lang="zh"><head><meta charset="UTF-8"><style>
body{margin:0;background:#f6f3eb;font-family:system-ui}#root{width:min(100vw,1000px);height:700px;margin:auto}
</style></head><body><div id="root"></div><script type="module">
import '/src/app/globals.css';import * as THREE from 'three';import React from 'react';import {createRoot} from 'react-dom/client';import {_roots} from '@react-three/fiber';import RoomScene from '/src/components/RoomScene.tsx';
const q=new URLSearchParams(location.search);const state=q.get('state');
let seats=state?[{seatNo:1,userId:'fixture-reader',nickname:'测试读者',avatar:q.get('avatar')||'fox',state,leaseUntil:'2099-01-01T00:00:00Z'}]:[];
window.sceneState=()=>_roots.get(document.querySelector('canvas'))?.store.getState();
const root=createRoot(document.getElementById('root'));let low=q.has('low'),tint,capacity=Number(q.get('capacity'))||2;
window.updateScene=next=>{if('seats' in next)seats=next.seats;if('low' in next)low=next.low;if('tint' in next)tint=next.tint;if('capacity' in next)capacity=next.capacity;root.render(React.createElement(React.StrictMode,null,React.createElement('div',{className:q.has('hero')?'hero-scene':'active-scene'},React.createElement(RoomScene,{capacity,seats,avatar:'fox',currentUserId:'fixture-reader',currentUserBookTint:tint,lowPower:low,onSeat:n=>{document.body.dataset.lastSeat=String(n)}}),q.has('hero')&&React.createElement('div',{className:'scene-caption'},'✦ 留一盏灯，给想读书的人。'),q.has('hero')&&React.createElement('button',{className:'scene-audio'},'阅读环境音'))))};window.updateScene({});

window.furnishingClips=()=>{
 const out=[];window.sceneState().scene.updateMatrixWorld(true);
 const insidePillow=p=>Math.hypot(Math.max(0,Math.abs(p.x)-.15),Math.max(0,Math.abs(p.y)-.16),Math.max(0,Math.abs(p.z)-.01))<.088;
 window.sceneState().scene.traverse(chair=>{
  if(!/^seat-/.test(chair.name))return;
  const fabric=chair.children.find(o=>o.isMesh&&o.material?.bumpScale===.055);
  const cloths=[];chair.traverse(o=>{if(o.isMesh&&[.03,.035].includes(o.material?.bumpScale))cloths.push(o)});
  const pillow=chair.children.find(o=>o.isMesh&&o.material?.bumpScale===.025);
  for(const cloth of cloths){let tested=0,clips=0,maxDepth=0;const a=cloth.geometry.attributes.position;const local=new THREE.Matrix4().copy(chair.matrixWorld).invert().multiply(cloth.matrixWorld);
   for(let i=0;i<a.count;i+=3){const v=new THREE.Vector3().fromBufferAttribute(a,i).applyMatrix4(local);if(v.y<.98)continue;
    const start=chair.localToWorld(new THREE.Vector3(v.x,3,v.z));const hit=new THREE.Raycaster(start,new THREE.Vector3(0,-1,0)).intersectObject(fabric,false)[0];
    if(hit){tested++;const top=chair.worldToLocal(hit.point.clone()).y,depth=top-v.y;if(depth>.008){clips++;maxDepth=Math.max(maxDepth,depth)}}
   }
   out.push({seat:chair.name,tested,clips,maxDepth});
  }
  if(cloths.some(o=>o.material.bumpScale===.03)){
   let armClips=0;const inv=new THREE.Matrix4().copy(chair.matrixWorld).invert();
   chair.children.filter(o=>o.isGroup&&!o.name).forEach(reader=>reader.traverse(o=>{if(!o.isMesh||o.isInstancedMesh||!o.geometry.attributes.position)return;const a=o.geometry.attributes.position;for(let i=0;i<a.count;i+=3){const p=new THREE.Vector3().fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);for(const side of [-1,1]){const sum=Math.pow(Math.abs((p.x-side*.64)/.225),2/.47)+Math.pow(Math.abs((p.y-.77)/.325),2/.47)+Math.pow(Math.abs((p.z-.06)/.62),2/.47);if(sum<.995)armClips++}}}));
   if(armClips)out.push({seat:chair.name,readerVerticesInside:armClips,object:'chair arm'});
  }
  if(pillow){let readerVerticesInside=0;
   // Both tilted backrest volumes can swallow a cushion parked on the rear arm.
   const backrests=[{center:[0,1.08,-.42],radii:[.75,.68,.285]},{center:[0,1.17,-.15],radii:[.525,.465,.17]}];
   const toChair=new THREE.Matrix4().copy(chair.matrixWorld).invert().multiply(pillow.matrixWorld);
   const positions=pillow.geometry.attributes.position;let backrestClips=0;
   for(let i=0;i<positions.count;i+=3){const p=new THREE.Vector3().fromBufferAttribute(positions,i).applyMatrix4(toChair);
    for(const b of backrests){const v=p.clone().sub(new THREE.Vector3(...b.center)).applyAxisAngle(new THREE.Vector3(1,0,0),.12);
     const sum=Math.pow(Math.abs(v.x/b.radii[0]),2/.47)+Math.pow(Math.abs(v.y/b.radii[1]),2/.47)+Math.pow(Math.abs(v.z/b.radii[2]),2/.47);
     if(sum<.985){backrestClips++;break;}
    }
   }
   if(backrestClips)out.push({seat:chair.name,readerVerticesInside:backrestClips,object:'pillow inside backrest'});
   if(Math.abs(pillow.rotation.x)>1){
    let bottom=Infinity;for(let i=0;i<positions.count;i++){bottom=Math.min(bottom,new THREE.Vector3().fromBufferAttribute(positions,i).applyMatrix4(toChair).y);}
    const center=new THREE.Vector3().setFromMatrixPosition(toChair),start=chair.localToWorld(new THREE.Vector3(center.x,3,center.z));
    const hit=new THREE.Raycaster(start,new THREE.Vector3(0,-1,0)).intersectObject(fabric,false)[0];
    const gap=hit?bottom-chair.worldToLocal(hit.point.clone()).y:null;
    if(gap===null||gap>.025||gap<-.008)out.push({seat:chair.name,readerVerticesInside:1,object:'pillow not resting on arm',gap});
   }

   const looseBook=chair.children.find(o=>o.isMesh&&o.geometry.parameters?.height===.055);
   if(looseBook){const inv=pillow.matrixWorld.clone().invert(),g=looseBook.geometry,a=g.attributes.position;let intersections=0;for(let i=0;i<(g.index?.count||a.count);i+=3){const vertices=[0,1,2].map(j=>new THREE.Vector3().fromBufferAttribute(a,g.index?g.index.getX(i+j):i+j));const probes=[...vertices,vertices[0].clone().add(vertices[1]).add(vertices[2]).divideScalar(3)];for(const p of probes){p.applyMatrix4(looseBook.matrixWorld).applyMatrix4(inv);if(insidePillow(p))intersections++}}if(intersections)out.push({seat:chair.name,readerVerticesInside:intersections,object:'empty book'})}

const inv=pillow.matrixWorld.clone().invert();
   chair.children.filter(o=>o.isGroup&&!o.name).forEach(reader=>reader.traverse(o=>{if(!o.isMesh||!o.geometry.attributes.position)return;const a=o.geometry.attributes.position;for(let i=0;i<a.count;i+=6){const p=new THREE.Vector3().fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld).applyMatrix4(inv);if(insidePillow(p))readerVerticesInside++}}));
   out.push({seat:chair.name,readerVerticesInside});
  }
 });return out;
};

</script></body></html>`;
const server=await createServer({configFile:false,root:process.cwd(),server:{host:'127.0.0.1',port:0},plugins:[{name:'display-fixture',configureServer(vite){vite.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/display-fixture.html'))return next();try{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml('/display-fixture.html',html));}catch(e){next(e);}});}}]});
let browser;
try {
 await mkdir('artifacts',{recursive:true});await server.listen();
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1100,height:800}}),errors=[],failures=[];
 page.on('pageerror',e=>errors.push(e.message));
 const url=`http://127.0.0.1:${server.httpServer.address().port}/display-fixture.html`;

 for(const capacity of [1,2,6]) {
  await page.goto(url+'?capacity='+capacity,{waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.sceneState()?.scene.getObjectByName('seat-1'));
  for(const avatar of ['empty','fox','dog','panda','sheep','rabbit','bear']) {
   await page.evaluate(({capacity,avatar})=>window.updateScene({low:true,seats:avatar==='empty'?[]:Array.from({length:capacity},(_,i)=>({seatNo:i+1,userId:i===0?'fixture-reader':'other-'+i,nickname:'读者'+(i+1),avatar,state:i%2?'resting':'reading',leaseUntil:'2099-01-01T00:00:00Z'}))}),{capacity,avatar});
   await page.waitForTimeout(180);
   const result=await page.evaluate(()=>window.furnishingClips());
   for(const entry of result){if('clips' in entry){assert.ok(entry.tested>20,'cloth surface must be sampled');if(entry.clips)failures.push({capacity,avatar,...entry});}else if(entry.readerVerticesInside)failures.push({capacity,avatar,...entry});}
   if(avatar!=='empty'){
    const labels=await page.locator('[data-occupied="true"]').allTextContents();
    if(labels.some((s,i)=>s.trim()!=='读者'+(i+1)))failures.push({capacity,avatar,labels});
   }
   if(['empty','dog','fox','rabbit'].includes(avatar))await page.screenshot({path:`artifacts/room-furnishings-${capacity}-${avatar}.png`});
  }
 }
 assert.deepEqual(errors,[]);if(failures.length)console.log(JSON.stringify(failures.slice(0,8)));assert.equal(failures.length,0);
 console.log('PASS: all room throws remain outside upholstery, pillows rest on arms and clear backrests/readers, occupied labels show only names');
} finally {await browser?.close();await server.close();}
