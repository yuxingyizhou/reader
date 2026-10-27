import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import sharp from 'sharp';
import {readerBrowser} from './helpers/reader-browser.mjs';
const css=[...readFileSync('src/app/layout.tsx','utf8').matchAll(/import '\.\/(.+?\.css)';/g)].map(m=>`<link rel="stylesheet" href="/src/app/${m[1]}"/>`).join('');
// Reuse the homepage's actual decorative layer, if present, with its real poster and CSS.
const glow=readFileSync('src/components/ReadingApp.tsx','utf8').includes('<div className="scene-glow"/>')?'<div class="scene-glow"></div>':'';
const f=await readerBrowser(`<html><head><meta charset="utf-8"/>${css}</head><body><div class="site home-returning" data-mode="room"><div class="hero-scene" style="width:800px;margin:30px auto">${glow}<button class="home-room-poster"><img class="room-poster" src="/images/rooms/sunroom-1.webp" width="1200" height="924"/></button></div></div><div class="site admin-site" data-mode="admin"><main class="admin-main"><div class="admin-page-heading"><h1>书房管理</h1></div><div class="admin-tabs" role="tablist"><button>账号</button><button aria-selected="true">书目</button><button>EPUB 文件</button></div><section class="admin-panel" id="root"></section></main></div><script type="module">import React from 'react';import{createRoot}from'react-dom/client';import AdminBooks from '/src/components/AdminBooks.tsx';createRoot(document.querySelector('#root')).render(React.createElement(AdminBooks));</script></body></html>`);
const books=[{id:'1',title:'可能性的艺术：比较政治学30讲',author:'刘瑜'},{id:'2',title:'打开',author:'周濂'},{id:'3',title:'这是一本很长很长的书名，用于验证多行文字也不会推动操作列或挤压删除按钮'.repeat(3),author:'长作者姓名'.repeat(10)}];
const results={};
try{
 await f.page.route('**/api/admin/books?*',r=>r.fulfill({json:{items:books,total:books.length,pages:1,page:1}}));await f.page.reload();await f.page.locator('.admin-book-list article').first().waitFor();await f.page.waitForFunction(()=>document.querySelector('.room-poster')?.naturalWidth>0);
 for(const width of [1920,1440,1138,800]){
  await f.page.setViewportSize({width,height:1000});
  const rows=await f.page.locator('.admin-book-list article').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect(),b=e.querySelector('button').getBoundingClientRect(),t=e.querySelector('h3').getBoundingClientRect();return {right:b.right,rowRight:r.right,height:b.height,buttonX:b.x,textRight:t.right};}));
  results['admin'+width]={rows,aligned:Math.max(...rows.map(r=>r.right))-Math.min(...rows.map(r=>r.right))<1,usable:rows.every(r=>r.height>=44&&r.textRight<=r.buttonX-10&&r.right<=r.rowRight)};
  if(width===1440)await f.page.screenshot({path:'artifacts/admin-layout-current.png',fullPage:true});
 }
 await f.page.setViewportSize({width:1440,height:1000});await f.page.locator('.hero-scene').scrollIntoViewIfNeeded();
 const clip=await f.page.locator('.hero-scene').boundingBox();const crop={left:Math.round(clip.width*.3),top:Math.round(clip.height*.2),width:Math.round(clip.width*.4),height:Math.round(clip.height*.6)};
 const displayed=await sharp(await f.page.locator('.hero-scene').screenshot()).extract(crop).raw().toBuffer();
 await f.page.locator('.scene-glow').evaluateAll(es=>es.forEach(e=>e.style.display='none'));
 const clear=await sharp(await f.page.locator('.hero-scene').screenshot()).extract(crop).raw().toBuffer();
 results.posterMeanDifference=displayed.reduce((n,v,i)=>n+Math.abs(v-clear[i]),0)/displayed.length;
 await f.page.locator('.hero-scene').screenshot({path:'artifacts/home-poster-clear-reference.png'});writeFileSync('artifacts/poster-admin-layout-results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
 assert.ok(results.posterMeanDifference<.15,'Room poster must not have a pale decorative layer composited over its artwork');
 for(const [key,r]of Object.entries(results))if(key.startsWith('admin')){assert.ok(r.aligned,key+': row actions must share one right edge');assert.ok(r.usable,key+': actions need 44px targets and no text overlap');}
 await f.page.getByRole('button',{name:'删除书目 打开',exact:true}).click();await f.page.getByRole('heading',{name:'删除这本书目？'}).waitFor();assert.equal(await f.page.getByRole('button',{name:'确认永久删除'}).isEnabled(),false);await f.page.getByRole('button',{name:'取消',exact:true}).click();
 console.log('PASS clear poster, fixed action columns, long-title wrapping, desktop/tablet sizing and guarded deletion.');
}finally{await f.close();}
