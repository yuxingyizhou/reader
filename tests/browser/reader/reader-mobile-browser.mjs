import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';

const styles=['globals','design-tokens','reader','room-responsive','reader-tablet','reader-annotations','reader-workspace','ui-modes','ui-cleanup','reader-mobile'];
const fixture=await readerBrowser(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${styles.map(file=>`<link rel="stylesheet" href="/src/styles/${file}.css">`).join('')}
</head><body><div class="direct-reader-site" data-mode="reader"><header class="direct-reader-header">朝生暮死</header><main class="direct-reader-main" id="root"></main></div>
<script type="module">
import React from 'react';
import {createRoot} from 'react-dom/client';
import MusicProvider from '/src/components/music/MusicProvider.tsx';
import RoomBookReader from '/src/components/reader/RoomBookReader.tsx';
createRoot(document.querySelector('#root')).render(React.createElement(MusicProvider,null,React.createElement(RoomBookReader,{
 userId:'guest',book:{id:'mobile',title:'纸间阅读测试'},state:'reading',seconds:42,connection:'connected',
 onRest:async()=>{},onResume:async()=>{},onExit:()=>{},onBack:()=>{},registerDocument:()=>()=>{},pageSound:false
})));
</script></body></html>`,{include:['react-dom','next/dynamic','next/link','next/navigation','lucide-react']});

try{
 const page=await fixture.browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 await page.route('**/api/**',route=>route.fulfill({json:route.request().url().includes('/api/session')?null:{enabled:false,connected:false,requiresLogin:true}}));
 await page.goto(fixture.base+'/reader-fixture');
 const zip=await makeReaderZip(readerEntries());
 const reader=page.getByRole('region',{name:'本次书籍阅读'});
 await reader.getByLabel('选择 EPUB 文件').setInputFiles({name:'mobile.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});
 const next=reader.getByRole('button',{name:'下一页',exact:true});
 const stage=reader.locator('.reader-paper-stage');
 const footer=reader.locator('.reader-tablet-footer');
 const close=reader.getByRole('button',{name:'关闭阅读面板',exact:true});
 const position=reader.locator('.reader-tablet-location');
 const cfi=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('shijian-reader-position:'+JSON.stringify(['guest','mobile']))||'null')?.cfi);
 const waitTurn=before=>page.waitForFunction(before=>JSON.parse(localStorage.getItem('shijian-reader-position:'+JSON.stringify(['guest','mobile']))||'null')?.cfi!==before,before,{timeout:5000});
 async function assertPhone(width,height){
  await page.setViewportSize({width,height});
  await page.waitForFunction(expected=>{
   const reader=document.querySelector('.room-book-reader'),stage=reader.querySelector('.reader-paper-stage');
   return reader.dataset.mobile==='true'&&reader.dataset.pageMode==='single'&&Math.abs(stage.clientWidth-Math.min(680,expected))<=1;
  },width);
  const b=await footer.boundingBox();
  assert.ok(b.y>=0&&b.y+b.height<=height+1,'Bottom navigation is within the viewport');
  for(const action of await reader.getByRole('group',{name:'阅读工具'}).getByRole('button').all()){
   const box=await action.boundingBox();
   assert.ok(box.width>=44&&box.height>=44,'Bottom actions provide a 44px touch target');
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 await next.waitFor();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('shijian-reader-position:'+JSON.stringify(['guest','mobile']))||'null')?.cfi);
 await assertPhone(390,844);
 assert.equal(await page.locator('.direct-reader-header').isVisible(),false);
 const inset=await stage.locator('iframe:visible').first().evaluate(frame=>frame.contentWindow.getComputedStyle(frame.contentDocument.body).marginLeft);
 assert.equal(inset,'20px');
 await page.screenshot({path:'artifacts/reader-phone-paper.png'});
 const client=await page.context().newCDPSession(page);
 async function swipe(dx,dy,edge=false){
  const box=await stage.boundingBox();
  const x=box.x+box.width*(edge ? .95 : .5),y=box.y+box.height*.5;
  const dispatch=(type,touchPoints)=>client.send('Input.dispatchTouchEvent',{type,touchPoints});
  await dispatch('touchStart',[{x,y,id:0}]);
  for(let step=1;step<=8;step++)await dispatch('touchMove',[{x:x+dx*step/8,y:y+dy*step/8,id:0}]);
  await dispatch('touchEnd',[]);
 }
 const start=await cfi();
 await swipe(-110,5);
 await waitTurn(start);
 const turned=await cfi();
 assert.ok(turned,'A horizontal swipe saves a new location');
 await swipe(100,-4);
 await waitTurn(turned);
 assert.equal(await cfi(),start,'Swiping back returns to the first page');
 for(const edge of [false,true]){
  await swipe(-8,120,edge);
  await page.waitForTimeout(650);
  assert.equal(await cfi(),start,'Vertical touch does not turn the page');
 }
 const activeFrame=stage.locator('.reader-page[data-reader-slot="1"] iframe');
 await activeFrame.evaluate(frame=>{
  const doc=frame.contentDocument,range=doc.createRange(),selection=doc.getSelection();
  range.selectNodeContents(doc.querySelector('p'));
  selection.removeAllRanges();
  selection.addRange(range);
 });
 await swipe(-110,6);
 await page.waitForTimeout(500);
 assert.equal(await cfi(),start,'Swiping with text selected keeps the current page');
 await reader.getByRole('menu',{name:'标注原文'}).getByRole('menuitem',{name:'关闭',exact:true}).tap();

 await page.evaluate(()=>Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
 await reader.getByRole('button',{name:'全屏阅读',exact:true}).tap();
 await page.waitForFunction(()=>document.querySelector('.room-book-reader').dataset.readerFocus==='true');
 await reader.getByRole('button',{name:'退出全屏',exact:true}).tap();
 await page.waitForFunction(()=>document.querySelector('.room-book-reader').dataset.readerFocus==='false');
 assert.equal(await cfi(),start,'Entering and leaving focus mode preserves the current location');
 await next.tap();
 await waitTurn(start);
 await reader.getByRole('button',{name:'上一页',exact:true}).tap();
 await waitTurn(turned);

 await reader.getByRole('button',{name:'目录',exact:true}).tap();
 const contents=reader.getByRole('complementary',{name:'书籍目录'});
 await contents.getByRole('button',{name:'第2章',exact:true}).tap();
 await page.waitForFunction(()=>document.querySelector('.reader-tablet-location')?.textContent.includes('第2章'));
 await position.tap();
 await reader.getByRole('complementary',{name:'阅读进度与章节'}).getByRole('slider').waitFor();
 await close.tap();
 await reader.getByRole('button',{name:'笔记',exact:true}).tap();
 await reader.getByRole('complementary',{name:'私人笔记'}).waitFor();
 await close.tap();
 await reader.getByRole('button',{name:'排版',exact:true}).tap();
 const settings=reader.getByRole('complementary',{name:'阅读设置'});
 await settings.getByRole('combobox',{name:'阅读纸色'}).selectOption('night');
 await settings.getByText('高级排版',{exact:true}).tap();
 await settings.getByRole('button',{name:'技术书',exact:true}).tap();
 await close.tap();
 await page.waitForFunction(()=>document.querySelector('.room-book-reader').classList.contains('reader-night'));
 await assertPhone(320,700);
 await assertPhone(844,390);
 assert.match(await position.innerText(),/第2章/);
 await page.screenshot({path:'artifacts/reader-phone-landscape.png'});
 await page.setViewportSize({width:1440,height:1000});
 await page.waitForFunction(()=>document.querySelector('.room-book-reader').dataset.pageMode==='double');
 assert.equal(await reader.getAttribute('data-mobile'),'false');
 console.log('PASS phone page sizes, native swipes, chapter and progress controls, notes, night theme and wide-screen preferences.');
} finally {
 await fixture.close();
}
