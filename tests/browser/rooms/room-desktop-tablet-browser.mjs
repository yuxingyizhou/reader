import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';

// Isolated backend only. Tablet viewports model logical CSS sizes, not panel pixels.
const server=await startLocalCloudflare();
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const capacity=Number(process.env.ROOM_LAYOUT_CAPACITY)||2;
try{
 for(const touch of [false,true]){
  const context=await browser.newContext({viewport:{width:touch?1400:2550,height:touch?1000:1334},hasTouch:touch,deviceScaleFactor:touch?2:1,reducedMotion:'reduce'});
  await context.addInitScript(()=>localStorage.setItem('reading-low-power','true'));
  const headers={origin:server.base};await context.request.post(server.base+'/api/auth/sign-in/anonymous',{headers,data:{}});
  const rpc=async(method,args={})=>{const r=await context.request.post(server.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200,await r.text());return(await r.json()).data;};
  await rpc('bootstrap_profile');const book=await rpc('add_book',{p_title:'桌面与平板布局验证',p_author:'自行编写'});
  const room=capacity===1?null:await rpc('create_room',{p_name:'响应式房间',p_visibility:'public',p_capacity:capacity});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.base+(room?'/?room='+room.id:''));if(!room)await page.getByRole('button',{name:/回到自己的书房/}).click();await page.getByRole('button',{name:new RegExp(book.title)}).click();
  await page.locator('.active-scene canvas').waitFor();
  await page.locator('.reading-controls').getByRole('button',{name:'打开音乐面板',exact:true}).click();await page.getByRole('dialog',{name:'网易云音乐'}).waitFor();await page.getByRole('dialog',{name:'网易云音乐'}).getByRole('button',{name:'关闭',exact:true}).click();
  const sizes=touch?[[1400,1000],[1120,800],[1000,1400],[800,1120],[1400,1000]]:[[2550,1334],[1920,1080],[1280,800]];
  for(const [width,height] of sizes){
   await page.setViewportSize({width,height});await page.waitForTimeout(400);
   const layout=await page.evaluate(()=>{const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom};};return {site:rect('.reading-site'),stage:rect('.active-scene'),canvas:rect('.active-scene canvas'),controls:rect('.reading-controls'),note:rect('.mekuru-scene-instruction'),font:parseFloat(getComputedStyle(document.querySelector('.control-cluster button')).fontSize),buttons:[...document.querySelectorAll('.reading-controls button')].map(e=>e.getBoundingClientRect().height),overflow:document.documentElement.scrollWidth>innerWidth};});
   assert.equal(layout.overflow,false,'No horizontal overflow '+JSON.stringify({touch,width,layout}));
   assert.ok(layout.canvas.bottom<=layout.note.top+1,'Room cannot overlap its instruction');
   if(!touch&&width>=1700){assert.ok(layout.site.width>=width*.82,'PC layout must use the wide screen');assert.ok(layout.stage.height>=height*.58,'PC room must grow with available height');assert.ok(layout.font>=14,'Desktop room controls must be legible');}
   if(touch){assert.ok(layout.buttons.every(h=>h>=44),'Every tablet room control needs a 44px target');assert.ok(layout.font>=14,'Tablet controls cannot use tiny desktop labels');}
   await page.locator('.reading-controls').scrollIntoViewIfNeeded();const obscured=await page.locator('.reading-controls button').evaluateAll(buttons=>buttons.filter(button=>{const r=button.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button')!==button;}).map(button=>button.textContent));assert.deepEqual(obscured,[],'Room controls cannot be obscured '+JSON.stringify({touch,width,height}));await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:server.root+`/room-${touch?'tablet':'pc'}-${width}x${height}.png`});
  }
  if(touch&&capacity!==6){
   const reader=page.getByRole('region',{name:'本次书籍阅读',exact:true});await page.getByRole('button',{name:'读这本书',exact:true}).click();
   const zip=await makeReaderZip(readerEntries());await reader.getByLabel('选择 EPUB 文件').setInputFiles({name:'layout.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});
   await reader.locator('.reader-page iframe:visible').first().waitFor();
   await reader.getByRole('button',{name:'全屏阅读',exact:true}).tap();await page.waitForFunction(()=>document.body.classList.contains('reader-focus-active'));
   for(const [width,height] of [[1400,1000],[1000,1400],[800,1120],[1120,800]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(700);
    const fit=await reader.evaluate(el=>{const b=s=>{const r=el.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right};};return {book:b('.reader-paper-stage'),toolbar:b('.reader-toolbar'),footer:b('.reader-tablet-footer'),overflow:document.documentElement.scrollWidth>innerWidth};});
    assert.ok(fit.book.top>=fit.toolbar.bottom-1&&fit.book.bottom<=fit.footer.top+1&&!fit.overflow,'Tablet fullscreen fits after rotation '+JSON.stringify({width,fit}));
    await page.waitForTimeout(3200);assert.equal(await reader.locator('.reader-toolbar').evaluate(e=>getComputedStyle(e).opacity),'1','Touch controls stay available without a mouse');
    assert.ok((await reader.getByRole('button',{name:'目录',exact:true}).boundingBox()).height>=44);
    await reader.getByRole('button',{name:'目录',exact:true}).tap();const close=await reader.getByRole('button',{name:'关闭阅读面板',exact:true}).boundingBox();assert.ok(close.height>=44&&close.width>=44);await reader.getByRole('button',{name:'关闭阅读面板',exact:true}).tap();
    const before=await reader.locator('.reader-pagination>span').textContent();await reader.getByRole('button',{name:'下一页',exact:true}).tap();await page.waitForFunction(t=>document.querySelector('.reader-pagination>span').textContent!==t,before);
    await page.screenshot({path:server.root+`/reader-tablet-${width}x${height}.png`});
   }
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS desktop room scale, tablet landscape/portrait controls, fullscreen rotation and touch navigation. '+server.root);
}finally{await browser.close();await server.stop();}
