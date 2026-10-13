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
window.supportGaps=()=>{const s=window.sceneState(),result=[];s.scene.updateMatrixWorld(true);s.scene.traverse(chair=>{if(!/^seat-/.test(chair.name))return;const surface=chair.children.find(o=>o.isMesh&&o.material?.bumpScale===.055),book=chair.children.find(o=>o.isMesh&&o.geometry.parameters?.height===.055);if(book){const base=new THREE.Vector3(0,-.0275,0).applyMatrix4(book.matrix),start=chair.localToWorld(base.clone().add(new THREE.Vector3(0,.04,0))),hit=new THREE.Raycaster(start,new THREE.Vector3(0,-1,0)).intersectObject(surface,false)[0];result.push({seat:chair.name+' book',gap:hit?hit.distance/chair.scale.x-.04:null});}const pillow=chair.children.find(o=>o.isMesh&&o.material?.bumpScale===.025);if(!pillow)return;const fabric=chair.children.find(o=>o.isMesh&&o.material?.bumpScale===.055);const p=pillow.geometry.attributes.position;let bottom=new THREE.Vector3(0,Infinity,0);for(let i=0;i<p.count;i++){const v=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(pillow.matrix);if(v.y<bottom.y)bottom.copy(v)}const origin=chair.localToWorld(bottom.clone().add(new THREE.Vector3(0,.005,0))),ray=new THREE.Raycaster(origin,new THREE.Vector3(0,-1,0));const hit=ray.intersectObject(fabric,false)[0];result.push({seat:chair.name,gap:hit?(hit.distance/ chair.scale.x)-.005:null});const throwMesh=chair.children.find(o=>o.isMesh&&o.material?.bumpScale===.03);if(throwMesh){const cloth=throwMesh.geometry.attributes.position;let inner=new THREE.Vector3(),score=Infinity;for(let i=0;i<cloth.count;i++){const v=new THREE.Vector3().fromBufferAttribute(cloth,i).applyMatrix4(throwMesh.matrix),d=Math.abs(Math.abs(v.x)-.32)+Math.abs(v.z-.12);if(d<score){score=d;inner.copy(v)}}const start=chair.localToWorld(inner.clone().add(new THREE.Vector3(0,.005,0))),hit=new THREE.Raycaster(start,new THREE.Vector3(0,-1,0)).intersectObject(fabric,false)[0];result.push({seat:chair.name+' blanket',gap:hit?hit.distance/chair.scale.x-.005:null});}});return result};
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
  await page.goto(url+'?capacity='+capacity+(capacity===1?'&hero':''),{waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.sceneState()?.scene.getObjectByName('seat-1'));
  const gaps=await page.evaluate(()=>window.supportGaps());
  assert.equal(gaps.length,(capacity===2?4:2)+capacity,'every empty book and armchair must have measured pillow and throw support');
  for(const p of gaps)if(p.gap===null||p.gap>.03)failures.push(`capacity ${capacity}, ${p.seat}: floating pillow gap ${p.gap}`);
  for(const width of [1100,1920,390,320]) {
   await page.setViewportSize({width,height:850});await page.waitForTimeout(350);
   await page.screenshot({path:`artifacts/room-display-${capacity}-${width}-empty.png`});
   const layout=await page.evaluate(()=>{const canvas=document.querySelector('canvas').getBoundingClientRect(),note=(document.querySelector('.scene-caption')||document.querySelector('.mekuru-scene-instruction')).getBoundingClientRect(),root=document.querySelector('#root').getBoundingClientRect(),labels=[...document.querySelectorAll('[data-seat-number]')].map(o=>o.getBoundingClientRect());return {bottom:canvas.bottom,noteTop:note.top,rootRight:root.right,canvasRight:canvas.right,labels:labels.map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}))}});
   if(layout.bottom>layout.noteTop)failures.push(`capacity ${capacity}, width ${width}: caption overlaps canvas by ${layout.bottom-layout.noteTop}px`);
   if(layout.canvasRight>layout.rootRight+1)failures.push(`capacity ${capacity}, width ${width}: horizontal overflow`);
   await page.evaluate(capacity=>window.updateScene({seats:Array.from({length:capacity},(_,i)=>({seatNo:i+1,userId:'fixture-'+i,nickname:'abcdefghijklmnopqrstuvw'+(i+1),avatar:['fox','dog','panda','sheep','rabbit','bear'][i],state:i===1?'resting':'reading',leaseUntil:'2099-01-01T00:00:00Z'}))}),capacity);
   await page.waitForTimeout(350);await page.screenshot({path:`artifacts/room-display-${capacity}-${width}-full.png`});
   const overlaps=await page.evaluate(()=>{const stage=document.querySelector('.mekuru-room-viewport').getBoundingClientRect();const boxes=[...document.querySelectorAll('[data-seat-number]')].map(e=>e.getBoundingClientRect()),bad=[];for(let i=0;i<boxes.length;i++){const r=boxes[i];if(r.top<stage.top||r.left<stage.left||r.right>stage.right||r.bottom>stage.bottom)bad.push({outside:i+1});}for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)bad.push({seats:[i+1,j+1],a:a.toJSON(),b:b.toJSON()});}return bad;});
   if(overlaps.length)failures.push(`capacity ${capacity}, width ${width}: overlapping reader labels ${JSON.stringify(overlaps)}`);
   await page.evaluate(()=>window.updateScene({seats:[]}));
  }
  await page.evaluate(()=>document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
  await page.getByTestId('room-fallback').waitFor();
  for(const width of [1100,390]) {
   await page.setViewportSize({width,height:850});await page.waitForTimeout(100);
   const layout=await page.evaluate(()=>{const stage=document.querySelector('.mekuru-fallback-viewport').getBoundingClientRect(),cards=[...document.querySelectorAll('[data-seat-number]')].map(e=>e.getBoundingClientRect()),note=document.querySelector('.mekuru-fallback-note').getBoundingClientRect();return {bottom:stage.bottom,noteTop:note.top,outside:cards.some(r=>r.left<stage.left||r.right>stage.right||r.top<stage.top||r.bottom>stage.bottom)};});
   assert.equal(await page.locator('[data-seat-number]').count(),capacity);
   if(layout.outside||layout.bottom>layout.noteTop)failures.push(`capacity ${capacity}, width ${width}: fallback furniture or note overflows`);
   await page.screenshot({path:`artifacts/room-display-${capacity}-${width}-fallback.png`});
  }
 }
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);console.log('PASS: supported cushions, reserved caption space and responsive room renders');
} finally {await browser?.close();await server.close();}
