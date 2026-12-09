// Real component/model, local fixtures only. No account or book API writes.
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const html=`<!doctype html><html lang="zh"><head><meta charset="utf-8"><link rel="icon" href="data:,"><style>.fixture{width:min(960px,92vw);margin:30px auto}.fixture .amber-grid{grid-template-columns:repeat(3,1fr)}</style></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import Amber from '/src/components/amber/Amber.tsx';import Dialog from '/src/components/shared/Dialog.tsx';
import '/src/styles/globals.css';import '/src/styles/books.css';import '/src/styles/bookshelf/bookshelf.css';import '/src/styles/amber.css';
window.openedNotes=0;const items=[{book:{id:'one',title:'瓦尔登湖',author:'亨利·戴维·梭罗'},seconds:19000,amberCreatedAt:'2026-10-18T01:00:00Z'},{book:{id:'two',title:'小王子',author:'安托万·德·圣埃克苏佩里'},seconds:7200,amberCreatedAt:null},{book:{id:'three',title:'旅行与读书',author:'读者'},seconds:18000,amberCreatedAt:'2026-10-18T02:00:00Z'}];
function App(){const [nested,setNested]=React.useState(false);const cards=React.createElement('div',{className:'amber-grid'},...items.map(item=>React.createElement(Amber,{key:item.book.id,item,onOpen:()=>window.openedNotes++})));return React.createElement('main',{className:'fixture'},React.createElement('button',{onClick:()=>setNested(true)},'打开书籍详情'),cards,nested&&React.createElement(Dialog,{label:'书籍详情',onClose:()=>setNested(false)},React.createElement(Amber,{item:items[0],onOpen:()=>window.openedNotes++})));}
createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>`;
const server=await createServer({configFile:false,optimizeDeps:{include:['react','react-dom/client','react/jsx-dev-runtime','next/dynamic','lucide-react','three','three/addons/environments/RoomEnvironment.js','three/addons/geometries/RoundedBoxGeometry.js','three/addons/utils/BufferGeometryUtils.js']},root:process.cwd(),resolve:{alias:{'@':resolve('src')}},esbuild:{jsx:'automatic'},server:{host:'127.0.0.1',port:0},plugins:[{name:'amber-fixture',configureServer(v){v.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/fixture.html'))return next();res.setHeader('Content-Type','text/html');res.end(await v.transformIndexHtml('/fixture.html',html));});}}]});
let browser;
try{
 await mkdir('artifacts',{recursive:true});await server.listen();browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.addInitScript(()=>{window.amberGL=[];window.amberDraws=0;const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){const gl=get.call(this,type,...args);if(type==='webgl2'&&gl&&!window.amberGL.includes(gl)){window.amberGL.push(gl);const draw=gl.drawElements;gl.drawElements=function(...args){window.amberDraws++;return draw.apply(this,args);};}return gl;};});
 const base='http://127.0.0.1:'+server.httpServer.address().port+'/fixture.html';
 await page.goto(base);await page.getByRole('button',{name:'查看《瓦尔登湖》的琥珀',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.amberGL.length),0,'The collection must allocate no WebGL renderer.');
 assert.equal(await page.getByRole('progressbar').getAttribute('value'),'7200');
 await page.screenshot({path:'artifacts/amber-collection.png'});
 await page.getByRole('button',{name:'查看《小王子》的阅读进度',exact:true}).click();assert.equal(await page.evaluate(()=>window.openedNotes),1);assert.equal(await page.locator('[data-amber-canvas]').count(),0);
 const open=page.getByRole('button',{name:'查看《瓦尔登湖》的琥珀',exact:true});await open.click();
 const dialog=page.getByRole('dialog',{name:'《瓦尔登湖》的琥珀',exact:true});await dialog.getByText('拖动琥珀，换个角度看看。也可以使用方向键。',{exact:true}).waitFor();
 const canvas=page.locator('[data-amber-canvas]');await canvas.waitFor();assert.equal(await page.evaluate(()=>window.amberGL.length),1);await page.waitForTimeout(250);
 const idleStart=await page.evaluate(()=>window.amberDraws);await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>window.amberDraws),idleStart,'Idle viewer must stop rendering.');
 await canvas.screenshot({path:'artifacts/amber-viewer-front.png'});await canvas.focus();await canvas.press('ArrowRight');await page.waitForTimeout(70);assert.ok(await page.evaluate(()=>window.amberDraws)>idleStart);const angleA=await canvas.screenshot();
 const box=await canvas.boundingBox();await page.mouse.move(box.x+box.width*.45,box.y+box.height*.45);await page.mouse.down();await page.mouse.move(box.x+box.width*.7,box.y+box.height*.56,{steps:8});await page.mouse.up();await page.waitForTimeout(70);const angleB=await canvas.screenshot();assert.notDeepEqual(angleA,angleB,'Dragging must change the actual rendered object.');
 await page.screenshot({path:'artifacts/amber-viewer-tilted.png'});await dialog.getByRole('button',{name:'复位',exact:true}).click();
 const bounds=await dialog.boundingBox();assert.ok(bounds.y>=0&&bounds.y+bounds.height<=900);
 await dialog.getByRole('button',{name:'查看阅读记录与笔记',exact:true}).click();assert.equal(await page.evaluate(()=>window.openedNotes),2);await dialog.waitFor({state:'detached'});await page.waitForTimeout(120);assert.equal(await page.evaluate(()=>window.amberGL.every(g=>g.isContextLost())),true,'Closing releases its WebGL context.');
 // Existing book-detail modal must remain open and regain focus after the nested specimen closes.
 await page.getByRole('button',{name:'打开书籍详情',exact:true}).click();const book=page.getByRole('dialog',{name:'书籍详情',exact:true});const nestedOpen=book.getByRole('button',{name:'查看《瓦尔登湖》的琥珀',exact:true});await nestedOpen.click();await dialog.waitFor();await dialog.getByRole('button',{name:'关闭',exact:true}).click();assert.equal(await book.isVisible(),true);assert.equal(await nestedOpen.evaluate(e=>e===document.activeElement),true);await book.getByRole('button',{name:'关闭',exact:true}).click();
 // Failed WebGL preserves poster and records action, without an unusable drag target.
 const fallback=await browser.newPage({viewport:{width:390,height:844}});await fallback.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:get.call(this,type,...args);};});await fallback.goto(base);await fallback.getByRole('button',{name:'查看《瓦尔登湖》的琥珀',exact:true}).click();await fallback.getByText('暂时无法打开三维视图，仍可查看预览和笔记。',{exact:true}).waitFor();assert.equal(await fallback.locator('.amber-detail-poster').isVisible(),true);await fallback.screenshot({path:'artifacts/amber-fallback.png'});await fallback.getByRole('button',{name:'查看阅读记录与笔记',exact:true}).click();assert.equal(await fallback.evaluate(()=>window.openedNotes),1);
 await writeFile('artifacts/amber-browser-results.json',JSON.stringify({idleDraws:idleStart,contexts:await page.evaluate(()=>window.amberGL.length),errors},null,2));assert.deepEqual(errors,[]);console.log('PASS no list WebGL, five-hour progress semantics, real drag/key rotation, idle stop, disposal, nested dialog, static fallback and notes.');
}finally{await browser?.close();await server.close();}
