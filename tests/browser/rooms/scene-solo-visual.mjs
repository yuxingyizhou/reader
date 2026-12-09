// Local fixtures only: no API calls or invented production occupants.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const html = `<!doctype html><html lang="zh"><head><meta charset="UTF-8"><style>
body{margin:0;background:#f6f3eb;font-family:system-ui}#root{width:min(100vw,1000px);height:700px;margin:auto}
</style></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {_roots} from '@react-three/fiber';import RoomScene from '/src/components/room/RoomScene.tsx';
const q=new URLSearchParams(location.search);const state=q.get('state');
let seats=state?[{seatNo:1,userId:'fixture-reader',nickname:'测试读者',avatar:q.get('avatar')||'fox',state,leaseUntil:'2099-01-01T00:00:00Z'}]:[];
window.sceneState=()=>_roots.get(document.querySelector('canvas'))?.store.getState();
window.sceneRenderFrames=0;window.sceneSubmitTimes=[];
window.observeFrames=()=>{const canvas=document.querySelector('canvas'),root=_roots.get(canvas);let started;const before=root.store.getState().internal.subscribe({current:()=>{window.sceneRenderFrames++;started=performance.now()}},-1,root.store),after=root.store.getState().internal.subscribe({current:()=>{window.sceneSubmitTimes.push(performance.now()-started)}},2,root.store);window.stopObserveFrames=()=>{before();after()}};
window.sceneMetrics=()=>{const s=window.sceneState(),times=[...window.sceneSubmitTimes].sort((a,b)=>a-b),geometries=new Set(),buffers=new Set();let bytes=0;s.scene.traverse(o=>{if(o.geometry){geometries.add(o.geometry);for(const attr of [...Object.values(o.geometry.attributes),o.geometry.index,o.instanceMatrix,o.instanceColor].filter(Boolean)){const array=attr.array||attr.data?.array;if(array&&!buffers.has(array)){buffers.add(array);bytes+=array.byteLength}}}});return {...s.gl.info.render,frame:window.sceneRenderFrames,geometries:s.gl.info.memory.geometries,textures:s.gl.info.memory.textures,dpr:s.gl.getPixelRatio(),shadows:s.gl.shadowMap.enabled,geometryMiB:Number((bytes/1048576).toFixed(2)),submitP95Ms:Number((times[Math.floor(times.length*.95)]||0).toFixed(2))}};
const root=createRoot(document.getElementById('root'));let low=q.has('low'),tint,capacity=1;
window.updateScene=next=>{if('seats' in next)seats=next.seats;if('low' in next)low=next.low;if('tint' in next)tint=next.tint;if('capacity' in next)capacity=next.capacity;root.render(React.createElement(React.StrictMode,null,React.createElement(RoomScene,{capacity,seats,avatar:'fox',currentUserId:'fixture-reader',currentUserBookTint:tint,lowPower:low,onSeat:n=>{document.body.dataset.lastSeat=String(n)}})))};window.updateScene({});
</script></body></html>`;
const server=await createServer({configFile:false,root:process.cwd(),server:{host:'127.0.0.1',port:0},plugins:[{name:'solo-fixture',configureServer(vite){vite.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/solo-fixture.html'))return next();try{res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml('/solo-fixture.html',html));}catch(e){next(e);}});}}]});
let browser;
try{
 await mkdir('artifacts',{recursive:true});await server.listen();
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1100,height:760}}),errors=[],metrics={};
 page.on('pageerror',e=>errors.push(e.message));
 const url=`http://127.0.0.1:${server.httpServer.address().port}/solo-fixture.html`;
 async function load(query,name){await page.goto(url+query,{waitUntil:'networkidle'});await page.getByTestId('reading-room-scene').waitFor();await page.evaluate(()=>window.observeFrames());await page.waitForTimeout(500);metrics[name]=await page.evaluate(()=>window.sceneMetrics());await page.screenshot({path:'artifacts/scene-solo-'+name+'.png'});}
 await load('','empty');
 assert.equal(await page.locator('[data-seat-number]').count(),1);
 assert.equal(await page.locator('[data-occupied="true"]').count(),0);
 const seat=page.getByRole('button',{name:'座位 1，空位，点击入座'});await seat.focus();await seat.press('Enter');
 assert.equal(await page.evaluate(()=>document.body.dataset.lastSeat),'1');
 await page.evaluate(()=>delete document.body.dataset.lastSeat);
 const label=await seat.boundingBox();await page.mouse.click(label.x+label.width/2,label.y+label.height/2+70);
 assert.equal(await page.evaluate(()=>document.body.dataset.lastSeat),'1','clicking the rendered empty armchair must still join its real seat');
 // The user requested the complete visual treatment first. Record costs without
 // imposing a speculative budget that would force premature visual reductions.
 for(const [query,name] of [['?state=reading','fox'],['?state=reading&avatar=bear','bear'],['?state=resting','resting']]){
  await load(query,name);assert.equal(await page.locator('[data-occupied="true"]').count(),1);
  assert.ok(metrics[name].dpr<=1.5);assert.ok(metrics[name].triangles>0);
  assert.equal(await page.getByRole('button',{name:`座位 1，测试读者，${name==='resting'?'稍作休息':'正在阅读'}`}).isDisabled(),true);
 }
 const start=await page.evaluate(()=>window.sceneMetrics().frame);await page.waitForTimeout(1050);
 const frames=await page.evaluate(()=>window.sceneMetrics().frame)-start;assert.ok(frames>0&&frames<=34,`animation must stay capped, got ${frames}`);
 // Exercise the same mounted renderer: resizing and setting changes must rebuild
 // postprocessing cleanly; account/seat updates must keep the environment alive.
 await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(100);
 const resizeBaseline=await page.evaluate(()=>window.sceneMetrics());
 for(const width of [900,1100,900,1100]){await page.setViewportSize({width,height:760});await page.waitForTimeout(400);assert.ok(await page.evaluate(()=>window.sceneMetrics().textures)<=resizeBaseline.textures,'resize must not accumulate render targets')}
 // Lazy render-target allocation can temporarily drop one texture. The
 // invariant is no growth across repeated cycles, with AO rendering restored.
 for(let i=0;i<3;i++){
  await page.evaluate(()=>window.updateScene({low:true}));await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.sceneMetrics().shadows),false);
  await page.evaluate(()=>window.updateScene({low:false,tint:'#ba8855'}));await page.waitForFunction(()=>window.sceneMetrics().calls>50,null,{timeout:3000});await page.waitForTimeout(400);
  assert.ok(await page.evaluate(()=>window.sceneMetrics().textures)<=resizeBaseline.textures,'quality changes must not accumulate render targets');
 }
 for(let i=0;i<3;i++){await page.evaluate(()=>window.updateScene({seats:[]}));await page.waitForTimeout(100);await page.evaluate(()=>window.updateScene({seats:[{seatNo:1,userId:'fixture-reader',nickname:'测试读者',avatar:'fox',state:'reading',leaseUntil:'2099-01-01T00:00:00Z'}]}));await page.waitForTimeout(100)}
 assert.ok(await page.evaluate(()=>window.sceneMetrics().textures)<=resizeBaseline.textures,'seat changes must not duplicate shared materials');
 assert.equal(await page.evaluate(()=>window.sceneMetrics().geometries),resizeBaseline.geometries,'seat changes must not accumulate geometry');
 await page.evaluate(()=>{window.stopObserveFrames();window.updateScene({capacity:10})});await page.waitForTimeout(250);
 assert.equal(await page.locator('[data-seat-number]').count(),10);assert.equal(await page.evaluate(()=>window.sceneState().gl.toneMappingExposure),1.12);
 await page.evaluate(()=>window.updateScene({capacity:1}));await page.waitForTimeout(250);
 assert.equal(await page.locator('[data-seat-number]').count(),1);assert.equal(await page.evaluate(()=>window.sceneState().gl.toneMappingExposure),1.04);
 await page.emulateMedia({reducedMotion:'no-preference'});
 await load('?low&state=reading','low-power');const lowFrame=metrics['low-power'].frame;await page.waitForTimeout(600);
 assert.equal(await page.evaluate(()=>window.sceneMetrics().frame),lowFrame);assert.equal(metrics['low-power'].shadows,false);assert.equal(metrics['low-power'].dpr,1);
 await page.emulateMedia({reducedMotion:'reduce'});await load('?state=reading','reduced-motion');const reducedFrame=metrics['reduced-motion'].frame;await page.waitForTimeout(600);
 assert.equal(await page.evaluate(()=>window.sceneMetrics().frame),reducedFrame);
 await page.evaluate(()=>document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost',{cancelable:true})));
 await page.getByTestId('room-fallback').waitFor();assert.equal(await page.locator('[data-seat-number]').count(),1);assert.equal(await page.locator('[data-occupied="true"]').count(),1);
 assert.deepEqual(errors,[]);await writeFile('artifacts/scene-solo-metrics.json',JSON.stringify(metrics,null,2));
 console.log('PASS: solo seats, both avatars, resting, measured costs, resize, setting/seat updates, capped frames, low power, reduced motion, context loss',JSON.stringify(metrics));
}finally{await browser?.close();await server.close();}
