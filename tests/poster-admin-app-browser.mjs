import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from './cloudflare-local.mjs';
const s=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const ctx=await browser.newContext({viewport:{width:1920,height:1080}}),headers={origin:s.base};
 const account={email:'poster-admin@example.com',name:'布局验证',password:'Poster-password-123'};
 assert.equal((await ctx.request.post(s.base+'/api/admin/bootstrap',{headers:{...headers,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:account})).status(),201);
 assert.equal((await ctx.request.post(s.base+'/api/auth/sign-in/email',{headers,data:account})).status(),200);
 const rpc=async(method,args={})=>{const r=await ctx.request.post(s.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200);return(await r.json()).data;};
 await rpc('bootstrap_profile');
 const titles=['可能性的艺术：比较政治学30讲','打开','这是一本较长书名，用于确认文字换行后操作仍然整齐排列'];
 for(const title of titles){const e=await rpc('add_shelf_entry',{p_metadata:{title,author:'布局验证作者'},p_status:'reading'});await rpc('register_shelf_book',{p_entry_id:e.id});}
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(s.base);await page.locator('.home-returning .home-room-poster img').waitFor();await page.waitForFunction(()=>document.querySelector('.home-room-poster img')?.naturalWidth>0);await expect(page.locator('.scene-glow')).toHaveCount(0);await page.locator('.hero').screenshot({path:'artifacts/home-poster-app-fixed.png'});
 await page.goto(s.base+'/admin/users');await page.getByRole('tab',{name:'书目',exact:true}).click();await expect(page.locator('.admin-book-list article')).toHaveCount(3);
 for(const width of [1920,1440,1138,800]){
  await page.setViewportSize({width,height:1080});const edges=await page.locator('.admin-book-list article>button').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {right:r.right,height:r.height};}));assert.ok(Math.max(...edges.map(r=>r.right))-Math.min(...edges.map(r=>r.right))<1);assert.ok(edges.every(r=>r.height>=44));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await page.setViewportSize({width:1920,height:1080});await page.screenshot({path:'artifacts/admin-app-fixed.png',fullPage:true});
 await page.getByRole('button',{name:'删除书目 打开',exact:true}).click();await page.getByRole('textbox',{name:'输入完整书名确认'}).fill('打开');await page.getByRole('button',{name:'确认永久删除',exact:true}).click();await expect(page.locator('.admin-book-list article')).toHaveCount(2);await page.getByRole('status').filter({hasText:'已删除'}).waitFor();await page.screenshot({path:'artifacts/admin-app-notice-fixed.png',fullPage:true});
 await page.getByRole('tab',{name:/账号/}).click();await page.getByRole('heading',{name:'创建读者账号'}).waitFor();await page.getByRole('tab',{name:'EPUB 文件',exact:true}).click();await page.getByRole('region',{name:'私人文件管理'}).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS built app: clear returning homepage, admin layout at four sizes, actual guarded deletion/notice, account and file tabs.');
}finally{await browser.close();await s.stop();}
