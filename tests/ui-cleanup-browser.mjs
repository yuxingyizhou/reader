import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from './cloudflare-local.mjs';
import {makeReaderZip,readerEntries} from './helpers/reader-fixtures.mjs';
const s=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),headers={origin:s.base};
 await ctx.request.post(s.base+'/api/admin/bootstrap',{headers:{...headers,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:{email:'cleanup@example.com',name:'界面验收',password:'Cleanup-password-123'}});
 await ctx.request.post(s.base+'/api/auth/sign-in/email',{headers,data:{email:'cleanup@example.com',password:'Cleanup-password-123'}});
 const rpc=async(method,args={})=>{const r=await ctx.request.post(s.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200);return(await r.json()).data;};
 await rpc('bootstrap_profile');const entry=await rpc('add_shelf_entry',{p_metadata:{title:'简洁界面样书',author:'自制作者',isbn:'9780140328721'},p_status:'reading'});await rpc('register_shelf_book',{p_entry_id:entry.id});const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>localStorage.setItem('reading-low-power','true'));await page.goto(s.base+'/bookshelf');await page.locator('.shelf-book').waitFor();
 await page.getByRole('button',{name:'书脊视图',exact:true}).click({timeout:5000});await page.getByRole('region',{name:'书脊书架'}).waitFor();assert.equal(await page.locator('.shelf-grid').count(),0);
 await page.getByRole('button',{name:'封面视图',exact:true}).click();assert.equal(await page.getByRole('region',{name:'书脊书架'}).count(),0);
 const search=page.getByRole('textbox',{name:'搜索书架',exact:true});await search.fill('9780140328721');await search.press('Enter');await expect(page.locator('.shelf-book')).toHaveCount(1);await page.getByRole('button',{name:'清空搜索',exact:true}).click();await expect(search).toHaveValue('');
 assert.equal(await page.getByText('把想读的、正读的和读过的书，放在一起。',{exact:true}).count(),0);assert.equal(await page.locator('.eyebrow').count(),0);
 await page.goto(s.base);await page.locator('.home-returning').waitFor();assert.equal(await page.locator('.home-features,.invitation-strip').count(),0);assert.equal(await page.getByRole('heading',{level:1}).count(),1);await page.screenshot({path:'artifacts/ui-cleanup-home.png',fullPage:true});
 await page.getByRole('button',{name:'进入公共书房',exact:true}).click();await page.getByRole('button',{name:/^查看书房 /}).first().click();assert.equal(await rpc('shelf_reading_context'),null);await page.getByRole('button',{name:'选择书籍并开始阅读',exact:true}).click();await page.getByRole('button',{name:new RegExp(entry.title)}).first().click();await page.getByRole('button',{name:'打开电子书',exact:true}).click();
 const reader=page.getByRole('region',{name:'本次书籍阅读'}),zip=await makeReaderZip(readerEntries());await reader.getByLabel('选择 EPUB 文件').setInputFiles({name:'cleanup.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await reader.locator('.reader-page iframe:visible').first().waitFor();
 assert.equal(await page.getByRole('navigation',{name:'主导航'}).isVisible(),false);assert.equal(await reader.locator('.reader-status-bar').isVisible(),false);await reader.getByRole('button',{name:'返回书库',exact:true}).waitFor();
 const presence=page.getByRole('complementary',{name:'共读状态'});assert.equal(await presence.getByRole('button').count(),1);await presence.getByRole('button').click();await presence.getByRole('button',{name:'返回书房',exact:true}).waitFor();const pop=await presence.locator('.presence-panel').boundingBox();assert.ok(pop.x>=0&&pop.x+pop.width<=1440,'Presence panel must stay inside the viewport');await page.keyboard.press('Escape');assert.equal(await presence.getByRole('button').count(),1);
 await reader.getByRole('button',{name:'更多阅读操作'}).click();await reader.getByRole('button',{name:'键盘快捷键',exact:true}).click();await reader.getByRole('complementary',{name:'键盘快捷键',exact:true}).waitFor();await reader.getByRole('button',{name:'关闭阅读面板'}).click();
 await page.screenshot({path:'artifacts/ui-cleanup-reader.png'});await reader.getByRole('button',{name:'返回书库',exact:true}).click();await page.getByRole('heading',{name:'结束这次阅读',exact:true}).waitFor();await page.getByRole('button',{name:'返回阅读',exact:true}).click();
 assert.deepEqual(errors,[]);console.log('PASS simplified returning home, exclusive shelf views, ISBN search, minimal reader navigation, accessible presence/help and guarded return.');
}finally{await browser.close();await s.stop();}
