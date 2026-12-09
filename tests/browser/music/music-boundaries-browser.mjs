// Real React components with isolated API fixtures; no private accounts or upstream calls.
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const html=`<!doctype html><html lang="zh"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import MusicProvider from '/src/components/music/MusicProvider.tsx';
import '/src/styles/globals.css';import '/src/styles/books.css';import '/src/styles/bookshelf/bookshelf.css';import '/src/styles/music.css';import '/src/styles/music-panel.css';
createRoot(document.getElementById('root')).render(React.createElement(MusicProvider,null,React.createElement('p',null,'Music audit fixture')));
</script></body></html>`;
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':resolve('src')}},esbuild:{jsx:'automatic'},server:{host:'127.0.0.1',port:0},plugins:[{name:'music-fixture',configureServer(v){v.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/fixture.html'))return next();res.setHeader('Content-Type','text/html');res.end(await v.transformIndexHtml('/fixture.html',html));});}}]});
let browser;
try{
 await mkdir('artifacts',{recursive:true});await server.listen();browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1366,height:768}}),errors=[],searches=[],failures=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/session',r=>r.fulfill({json:null}));
 let hold=null,playbackHold=null,failLists=false,emptyLists=false;
 await page.route('**/artwork-missing.png',r=>r.fulfill({status:404,body:''}));
 await page.route('**/api/music/netease/**',async r=>{
  const path=new URL(r.request().url()).pathname.split('/netease/')[1];
  if(path==='connection')return r.fulfill({json:{enabled:true,connected:true,requiresLogin:false}});
  if(path==='playlists')return failLists?r.fulfill({status:502,json:{error:{code:'MUSIC_UPSTREAM_UNAVAILABLE'}}}):r.fulfill({json:{items:emptyLists?[]:Array.from({length:30},(_,i)=>({id:String(i),title:'阅读时听的音乐 · '+i,coverUrl:i===0?'/artwork-missing.png':null,trackCount:30})),page:1,hasMore:false}});
  if(path==='tracks')return r.fulfill({json:{items:Array.from({length:30},(_,i)=>({id:String(i),title:'安静的夜晚 · '+i,artists:['作曲者'],album:'阅读时听的音乐',coverUrl:null,durationMs:120000})),page:1,hasMore:false}});
  if(path==='playback'){if(playbackHold)await playbackHold;return r.fulfill({status:502,json:{error:{code:'MUSIC_UNPLAYABLE'}}});}
  if(path==='search'){
   const q=r.request().postDataJSON();searches.push(q);if(hold)await hold;
   return r.fulfill({json:{items:[{id:q.q+q.page,title:q.q+' 第'+q.page+'页',artists:['作曲者'],album:'安静地读书',coverUrl:null,durationMs:120000}],page:q.page,hasMore:true}});
  }
  return r.fulfill({json:{items:[],page:1,hasMore:false}});
 });
 await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/fixture.html`);
 await page.getByRole('button',{name:'打开音乐面板'}).click();await page.getByText('已连接网易云',{exact:true}).waitFor();
 await page.locator('.music-playlists button').first().locator('.music-artwork svg').waitFor();
 await page.screenshot({path:'artifacts/music-audit-before.png'});
 const dialog=page.getByRole('dialog',{name:'网易云音乐'});
 await dialog.getByRole('button',{name:'搜索',exact:true}).click();const input=page.getByRole('textbox',{name:'搜索音乐'});
 await input.fill('钢琴');await input.press('Enter');await page.getByRole('button',{name:'播放 钢琴 第1页'}).waitFor();
 await input.fill('雨声');await page.getByRole('button',{name:'下一页'}).click();await page.waitForFunction(()=>document.querySelector('.music-pagination')?.textContent.includes('第 2 页'));
 try{assert.deepEqual(searches.at(-1),{q:'钢琴',page:2},'Pagination must use the submitted query, not an unsubmitted draft.');}catch(e){failures.push(e.message);}
 let release;hold=new Promise(r=>release=r);await input.fill('夜曲');await input.press('Enter');await page.getByRole('button',{name:'搜索中…'}).waitFor();
 try{assert.equal(await page.locator('.music-tracks button').count(),0,'Old results must not remain actionable during a new search.');}catch(e){failures.push(e.message);}
 release();hold=null;await page.getByRole('button',{name:'播放 夜曲 第1页'}).waitFor();
 await dialog.getByRole('button',{name:'我的歌单',exact:true}).click();await page.getByRole('button',{name:'阅读时听的音乐 · 0 30 首',exact:true}).click();
 let releasePlayback;playbackHold=new Promise(r=>releasePlayback=r);await page.getByRole('button',{name:'播放 安静的夜晚 · 0',exact:true}).click();await page.locator('.music-tracks [aria-current=true]').getByText('加载中',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'正在加载音乐',exact:true}).isDisabled(),true);releasePlayback();playbackHold=null;await page.getByRole('alert').waitFor();
 await page.screenshot({path:'artifacts/music-panel-long-list.png'});
 const layout=await dialog.evaluate(d=>{const a=d.getBoundingClientRect(),b=d.querySelector('.music-now').getBoundingClientRect();return {viewportHeight:innerHeight,dialog:{top:a.top,bottom:a.bottom,height:a.height,scrollHeight:d.scrollHeight},transport:{top:b.top,bottom:b.bottom},visibleControls:b.bottom<=Math.min(a.bottom,innerHeight)};});
 try{assert.equal(layout.visibleControls,true,'Playback controls must remain visible under a long playlist.');}catch(e){failures.push(e.message);}
 try{assert.equal(await page.locator('.music-tracks [aria-current=true]').getByText('播放失败',{exact:true}).count(),1,'Current row must identify failure instead of suggesting playback.');}catch(e){failures.push(e.message);}
 try{assert.match(await page.getByRole('alert').innerText(),/版权或会员限制/,'Playback error code should produce the specific user-facing explanation.');}catch(e){failures.push(e.message);}
 const sizes=[];
 for(const [width,height] of [[1440,900],[1366,768],[1024,600],[900,500],[390,844]]){
  await page.setViewportSize({width,height});
  const check=await dialog.evaluate(d=>{
   const content=d.querySelector('.music-content'),footer=d.querySelector('.music-player-footer'),controls=d.querySelector('.music-transport').getBoundingClientRect(),progress=d.querySelector('.music-progress').getBoundingClientRect(),f=footer.getBoundingClientRect();
   const top=f.top;content.scrollTop=content.scrollHeight;
   return {footerVisible:f.top>=0&&f.bottom<=innerHeight,controlsVisible:controls.top>=0&&controls.bottom<=innerHeight,progressVisible:progress.top>=0&&progress.bottom<=innerHeight,noOuterScroll:d.scrollHeight<=d.clientHeight+2,noHorizontalScroll:d.scrollWidth<=d.clientWidth+2,stationary:Math.abs(footer.getBoundingClientRect().top-top)<1,scrollableContent:content.scrollHeight>content.clientHeight};
  });
  sizes.push({width,height,...check});assert.ok(Object.values(check).every(Boolean),JSON.stringify(sizes.at(-1)));await page.screenshot({path:`artifacts/music-panel-${width}x${height}.png`});
 }
 await page.setViewportSize({width:1366,height:768});
 await page.getByLabel('音乐设置',{exact:true}).click();await page.getByRole('button',{name:'停止并清空',exact:true}).click();await dialog.getByRole('button',{name:'队列',exact:true}).click();await page.getByRole('heading',{name:'还没有待播歌曲'}).waitFor();
 assert.equal(await page.locator('.music-now').count(),0);await page.getByRole('button',{name:'去我的歌单'}).click();await page.locator('.music-playlists button').first().waitFor();
 await dialog.getByRole('button',{name:'搜索',exact:true}).click();failLists=true;await dialog.getByRole('button',{name:'我的歌单',exact:true}).click();await page.getByRole('alert').waitFor();failLists=false;emptyLists=true;await page.getByRole('button',{name:'重试',exact:true}).click();await page.getByText('还没有找到歌单。可以先搜索一首喜欢的歌。',{exact:true}).waitFor();assert.equal(await page.getByRole('alert').count(),0);
 assert.deepEqual(errors,[]);await writeFile('artifacts/music-boundaries-results.json',JSON.stringify({searches,failures,layout,sizes},null,2));assert.deepEqual(failures,[]);console.log('PASS search pagination, stale results, failed-row/error explanation, empty queue and 5 viewport fixed-player checks. Layout: '+JSON.stringify(layout));
}finally{await browser?.close();await server.close();}
