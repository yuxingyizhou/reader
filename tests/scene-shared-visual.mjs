// Local fixtures only: no API calls or invented production occupants.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const html = `<!doctype html><html lang="zh"><head><meta charset="UTF-8"><style>
body{margin:0;background:#f6f3eb;font-family:system-ui}#root{width:min(100vw,1000px);height:700px;margin:auto}
</style></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {_roots} from '@react-three/fiber';import RoomScene from '/src/components/RoomScene.tsx';
const q=new URLSearchParams(location.search);const state=q.get('state');
let seats=state?[{seatNo:1,userId:'fixture-reader',nickname:'测试读者',avatar:q.get('avatar')||'fox',state,leaseUntil:'2099-01-01T00:00:00Z'}]:[];
window.sceneState=()=>_roots.get(document.querySelector('canvas'))?.store.getState();
window.sceneRenderFrames=0;window.sceneSubmitTimes=[];
window.observeFrames=()=>{const canvas=document.querySelector('canvas'),root=_roots.get(canvas);let started;const before=root.store.getState().internal.subscribe({current:()=>{window.sceneRenderFrames++;started=performance.now()}},-1,root.store),after=root.store.getState().internal.subscribe({current:()=>{window.sceneSubmitTimes.push(performance.now()-started)}},2,root.store);window.stopObserveFrames=()=>{before();after()}};
window.sceneMetrics=()=>{const s=window.sceneState(),times=[...window.sceneSubmitTimes].sort((a,b)=>a-b),geometries=new Set(),buffers=new Set();let bytes=0;s.scene.traverse(o=>{if(o.geometry){geometries.add(o.geometry);for(const attr of [...Object.values(o.geometry.attributes),o.geometry.index,o.instanceMatrix,o.instanceColor].filter(Boolean)){const array=attr.array||attr.data?.array;if(array&&!buffers.has(array)){buffers.add(array);bytes+=array.byteLength}}}});return {...s.gl.info.render,frame:window.sceneRenderFrames,geometries:s.gl.info.memory.geometries,textures:s.gl.info.memory.textures,dpr:s.gl.getPixelRatio(),shadows:s.gl.shadowMap.enabled,geometryMiB:Number((bytes/1048576).toFixed(2)),submitP95Ms:Number((times[Math.floor(times.length*.95)]||0).toFixed(2))}};
const root=createRoot(document.getElementById('root'));let low=q.has('low'),tint,capacity=Number(q.get('capacity'))||2;
window.updateScene=next=>{if('seats' in next)seats=next.seats;if('low' in next)low=next.low;if('tint' in next)tint=next.tint;if('capacity' in next)capacity=next.capacity;root.render(React.createElement(React.StrictMode,null,React.createElement(RoomScene,{capacity,seats,avatar:'fox',currentUserId:'fixture-reader',currentUserBookTint:tint,lowPower:low,onSeat:n=>{document.body.dataset.lastSeat=String(n)}})))};window.updateScene({});
</script></body></html>`;
const server=await createServer({configFile:false,root:process.cwd(),server:{host:'127.0.0.1',port:0},plugins:[{name:'shared-fixture',configureServer(vite){vite.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/shared-fixture.html'))return next();try{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml('/shared-fixture.html',html));}catch(e){next(e);}});}}]});
let browser;
try {
 await mkdir('artifacts',{recursive:true});await server.listen();
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1100,height:800}}),errors=[],metrics={};
 page.on('pageerror',e=>errors.push(e.message));
 const url=`http://127.0.0.1:${server.httpServer.address().port}/shared-fixture.html`;
 for(const capacity of [2,6]) {
  await page.goto(url+'?capacity='+capacity,{waitUntil:'networkidle'});
  await page.getByTestId('reading-room-scene').waitFor();
  await page.waitForFunction(capacity=>window.sceneState()?.scene.getObjectByName(capacity===2?'room-v2-duo_01':'room-v2-group_01'),capacity,{timeout:3000});
  assert.equal(await page.locator('[data-seat-number]').count(),capacity);
  assert.equal(await page.locator('[data-occupied="true"]').count(),0);
  for(let i=1;i<=capacity;i++) {const seat=page.getByRole('button',{name:`座位 ${i}，空位，点击入座`});await seat.focus();await seat.press('Enter');assert.equal(await page.evaluate(()=>document.body.dataset.lastSeat),String(i));}
  for(let i=1;i<=capacity;i++){const point=await page.evaluate(i=>{const s=window.sceneState(),o=s.scene.getObjectByName('seat-'+i),p=o.position.clone().set(0,.85,0).applyMatrix4(o.matrixWorld).project(s.camera),b=document.querySelector('canvas').getBoundingClientRect();return {x:b.x+(p.x+1)*b.width/2,y:b.y+(1-p.y)*b.height/2}},i);await page.evaluate(()=>delete document.body.dataset.lastSeat);await page.mouse.click(point.x,point.y);assert.equal(await page.evaluate(()=>document.body.dataset.lastSeat),String(i),'3D furniture must select its own seat');}
  await page.evaluate(()=>window.observeFrames());await page.waitForTimeout(500);
  await page.screenshot({path:`artifacts/scene-shared-${capacity}-empty.png`});
  await page.evaluate(capacity=>window.updateScene({seats:Array.from({length:capacity},(_,i)=>({seatNo:i+1,userId:'fixture-'+i,nickname:'读者'+(i+1),avatar:capacity===2?['fox','dog'][i]:['bear','fox','panda','sheep','rabbit','fox'][i],state:i===1?'resting':'reading',leaseUntil:'2099-01-01T00:00:00Z'}))}),capacity);
  await page.waitForTimeout(600);await page.evaluate(()=>window.sceneSubmitTimes=[]);await page.waitForTimeout(1800);
  assert.equal(await page.locator('[data-occupied="true"]').count(),capacity);
  metrics[capacity]=await page.evaluate(()=>window.sceneMetrics());
  await page.screenshot({path:`artifacts/scene-shared-${capacity}-full.png`});
  const frame=await page.evaluate(()=>window.sceneRenderFrames);await page.waitForTimeout(1050);
  const frames=await page.evaluate(()=>window.sceneRenderFrames)-frame;assert.ok(frames>0&&frames<=34);
  await page.evaluate(()=>window.updateScene({low:true}));await page.waitForTimeout(300);
  metrics[capacity+'-low']=await page.evaluate(()=>window.sceneMetrics());const low=await page.evaluate(()=>window.sceneRenderFrames);await page.waitForTimeout(600);await page.evaluate(()=>window.sceneSubmitTimes=[]);await page.waitForTimeout(1800);
  assert.equal(await page.evaluate(()=>window.sceneRenderFrames),low);assert.equal(metrics[capacity+'-low'].shadows,false);
  await page.emulateMedia({reducedMotion:'reduce'});await page.evaluate(()=>window.updateScene({low:false}));await page.waitForTimeout(1500);await page.evaluate(()=>window.sceneState().invalidate());await page.waitForTimeout(500);
  const baseline=await page.evaluate(()=>window.sceneMetrics());
  for(const next of [1,2,6,2,6]) {await page.evaluate(capacity=>window.updateScene({capacity}),next);await page.waitForTimeout(400);assert.equal(await page.locator('[data-seat-number]').count(),next);}
  await page.evaluate(capacity=>window.updateScene({capacity}),capacity);// R3F defers disposal of declarative geometry to its idle queue.
  await page.waitForTimeout(2000);await page.evaluate(()=>window.sceneState().invalidate());await page.waitForTimeout(400);
  const after=await page.evaluate(()=>window.sceneMetrics());assert.ok(after.textures<=baseline.textures,'room changes must release textures');assert.equal(after.geometries,baseline.geometries,'room changes must release geometries');
  await page.evaluate(()=>document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
  await page.getByTestId('room-fallback').waitFor();assert.equal(await page.locator('[data-seat-number]').count(),capacity);
  await page.emulateMedia({reducedMotion:'no-preference'});
 }
 assert.deepEqual(errors,[]);await writeFile('artifacts/scene-shared-metrics.json',JSON.stringify(metrics,null,2));console.log('PASS shared room seats, keyboard, occupants, scene changes, quality, costs and context fallback',JSON.stringify(metrics));
} finally {await browser?.close();await server.close();}
