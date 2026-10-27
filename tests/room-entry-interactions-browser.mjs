import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from './cloudflare-local.mjs';
const s=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),headers={origin:s.base};
 await ctx.request.post(s.base+'/api/auth/sign-in/anonymous',{headers,data:{}});
 const rpc=async(method,args={})=>{const r=await ctx.request.post(s.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200,await r.text());return(await r.json()).data;};
 await rpc('bootstrap_profile');const book=await rpc('add_book',{p_title:'交互验收书',p_author:'本地作者'});
 for(let n=0;n<7;n++)await rpc('add_book',{p_title:n===0?'这是一本用于验证长书名在列表中仍然保持清晰并且不会挤走阅读按钮的示例书目':'列表书目 '+n,p_author:'测试作者'});
 const invited=await rpc('create_room',{p_name:'六人邀请验收',p_visibility:'invite',p_capacity:6}),token=await rpc('rotate_invite',{p_room_id:invited.id});
 await ctx.clearCookies();await ctx.request.post(s.base+'/api/auth/sign-in/anonymous',{headers,data:{}});await rpc('bootstrap_profile');
 await ctx.addInitScript(()=>localStorage.setItem('reading-low-power','true'));const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));let joins=0,failMetadata=true;
 await page.route('**/api/rpc',async route=>{const {method}=route.request().postDataJSON();if(method==='join_book_session')joins++;if(method==='book_room_snapshot'&&failMetadata){failMetadata=false;return route.fulfill({status:503,json:{error:{code:'UNAVAILABLE'}}});}await route.continue();});
 await page.goto(s.base+'/?room='+invited.id+'&invite='+token);
 await page.getByRole('button',{name:'重试读取',exact:true}).click();
 await page.getByRole('region',{name:'本次选书'}).waitFor();assert.equal(joins,0,'Opening an invitation must only read metadata, never attempt a join');
 await page.getByRole('img',{name:'六人书房静态预览',exact:true}).waitFor();
 await expect(page.getByRole('button',{name:'打开音乐面板',exact:true})).toBeVisible();await expect(page.locator('.music-dock')).toBeHidden();
 const inspect=async(label)=>{
  await page.locator('.room-entry .book-pick').first().waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('.room-entry img')].every(el=>el.complete&&el.naturalWidth>0));
  assert.equal(await page.locator('canvas').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,label+' horizontal overflow');
  const rows=await page.locator('.room-entry .book-pick').evaluateAll(els=>els.map(el=>({height:el.getBoundingClientRect().height,action:el.querySelector('.book-pick-action').getBoundingClientRect(),info:el.querySelector('.book-pick-info').getBoundingClientRect()})));
  for(const row of rows){assert.ok(row.height>=44&&row.height<=110,label+' readable row size');assert.ok(row.action.x>=row.info.right-1,label+' action does not overlap title');}
  const pager=page.getByRole('navigation',{name:'选书分页'}).getByRole('button',{name:'下一页',exact:true});await pager.scrollIntoViewIfNeeded();assert.equal(await pager.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===el;}),true,label+' pagination must not be covered by floating widgets');await page.evaluate(()=>{window.scrollTo(0,0);const pane=document.querySelector('.room-entry-selection>div');pane.scrollTop=0;});await page.screenshot({path:'artifacts/room-entry-'+label+'.png'});
  const add=page.getByText('添加书目',{exact:true});await add.click();const submit=page.getByRole('button',{name:'添加并开始阅读',exact:true});await submit.scrollIntoViewIfNeeded();await expect(submit).toBeInViewport();await add.click();
 };
 await inspect('desktop');await page.setViewportSize({width:2550,height:1334});await inspect('wide');
 await page.setViewportSize({width:1120,height:800});await inspect('landscape');await page.setViewportSize({width:800,height:1120});await inspect('portrait');await page.setViewportSize({width:1440,height:1000});
 const search=page.getByRole('textbox',{name:'查找已有书籍'});await search.fill(book.title);await page.getByRole('button',{name:new RegExp(book.title+'，')}).click();await page.getByRole('button',{name:'打开电子书',exact:true}).waitFor();const before=await rpc('shelf_reading_context');assert.equal(before.roomId,invited.id);
 await page.getByRole('button',{name:'书房更多操作',exact:true}).click();await page.getByRole('menuitem',{name:'换一间书房',exact:true}).click();await page.getByRole('button',{name:/^查看书房 /}).first().click();await page.getByRole('button',{name:'结束当前阅读并换房',exact:true}).click();await page.getByRole('button',{name:'返回阅读',exact:true}).click();
 await page.getByRole('button',{name:'打开电子书',exact:true}).waitFor();assert.deepEqual(await rpc('shelf_reading_context'),before,'Cancel room switch keeps the existing visit');
 await page.getByRole('button',{name:'书房更多操作',exact:true}).click();await page.getByRole('menuitem',{name:'换一间书房',exact:true}).click();await page.getByRole('button',{name:/^查看书房 /}).first().click();await page.getByRole('button',{name:'结束当前阅读并换房',exact:true}).click();await page.getByRole('button',{name:'直接结束阅读',exact:true}).click();await page.getByRole('region',{name:'本次选书'}).waitFor();assert.equal(await rpc('shelf_reading_context'),null,'Confirmed switch ends old visit but waits for explicit book choice');
 assert.equal((await rpc('my_reading_history_page',{p_book_id:book.id,p_page:1})).total,0,'Sub-ten-minute visit is not recorded');
 await page.goto(s.base+'/discussion');await page.getByRole('heading',{name:'选择讨论的书',exact:true}).waitFor();await page.getByRole('textbox',{name:'查找已有书籍'}).fill(book.title);await page.getByRole('button',{name:new RegExp(book.title+'，')}).click();await page.getByRole('heading',{name:'这本书的阅读体会',exact:true}).waitFor();assert.equal(await rpc('shelf_reading_context'),null,'Discussion selection never starts timing');assert.deepEqual(errors,[]);
 const touch=await browser.newContext({viewport:{width:1120,height:800},hasTouch:true,deviceScaleFactor:2,storageState:await ctx.storageState()});const tablet=await touch.newPage();await tablet.goto(s.base+'/?room='+invited.id+'&invite='+token);for(const size of [{width:1120,height:800},{width:800,height:1120}]){await tablet.setViewportSize(size);await tablet.locator('.room-entry .book-pick').first().waitFor();assert.equal(await tablet.evaluate(()=>matchMedia('(pointer: coarse)').matches),true);assert.equal(await tablet.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);const row=await tablet.locator('.room-entry .book-pick').first().boundingBox();assert.ok(row.height>=76);await tablet.getByText('添加书目',{exact:true}).tap();await tablet.getByRole('textbox',{name:'书名',exact:true}).fill('仅验证草稿');await tablet.getByText('添加书目',{exact:true}).tap();await tablet.evaluate(()=>{window.scrollTo(0,0);document.querySelector('.room-entry-selection>div').scrollTop=0;});await tablet.screenshot({path:'artifacts/room-entry-touch-'+size.width+'.png'});}await touch.close();
 console.log('PASS invitation read/retry without join, desktop/tablet layouts, manual form reachability, cancel/confirm room switch, ten-minute rule and Discussion picker.');
}finally{await browser.close();await s.stop();}
