import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),headers={origin:server.base};await context.request.post(server.base+'/api/admin/bootstrap',{headers:{...headers,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:{email:'admin@example.com',name:'Admin',password:'Admin-password-123'}});await context.request.post(server.base+'/api/auth/sign-in/email',{headers,data:{email:'admin@example.com',password:'Admin-password-123'}});await context.addInitScript(()=>localStorage.setItem('reading-low-power','true'));const page=await context.newPage();await page.goto(server.base+'/bookshelf');await page.getByRole('button',{name:'添加 / 导入书籍',exact:true}).click();await page.getByRole('button',{name:'EPUB',exact:true}).click({timeout:5000});const zip=await makeReaderZip(readerEntries());await page.getByLabel('上传 EPUB 文件').setInputFiles({name:'private.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await page.getByRole('textbox',{name:'确认书名',exact:true}).fill('我的私人EPUB测试');await page.getByRole('textbox',{name:'确认作者',exact:true}).fill('本机作者');await page.getByRole('checkbox',{name:'确认保存',exact:true}).check();await page.getByRole('button',{name:'确认上传',exact:true}).click();await page.getByText(/已保存到你的私人书架/).waitFor();await page.getByRole('button',{name:'完成',exact:true}).click();await page.getByRole('button',{name:/我的私人EPUB测试/}).first().click();await page.getByRole('button',{name:'直接阅读',exact:true}).click();await page.waitForURL('**/read?**');const reader=page.getByRole('region',{name:'本次书籍阅读'});await reader.locator('.reader-page iframe:visible').first().waitFor();assert.equal(await page.locator('canvas').count(),0,'Direct reading has no 3D room');
 const gap=await reader.locator('.reader-footer-controls').evaluate(el=>
  document.documentElement.scrollHeight-Math.max(innerHeight,el.getBoundingClientRect().bottom+scrollY));
 assert.ok(gap<=24,'Unexpected blank space below reader controls: '+gap);
 await reader.getByRole('button',{name:'全屏阅读',exact:true}).click();
 await page.locator('.room-book-reader.reader-focus').waitFor({timeout:4000});
 await reader.getByRole('button',{name:'阅读设置',exact:true}).click();
 const size=reader.getByLabel('阅读字号');
 await size.selectOption(await size.inputValue()==='20'?'22':'20');
 const notice=page.getByText('排版已保存到这本书',{exact:true});
 await notice.waitFor({timeout:4000});
 const elapsed=notice.evaluate(el=>new Promise(resolve=>{
  const start=performance.now();
  const observer=new MutationObserver(()=>{
   if(!el.isConnected){observer.disconnect();resolve(performance.now()-start)}
  });
  observer.observe(el.parentNode,{childList:true});
 }));
 const check=await notice.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return {dx:r.x+r.width/2-innerWidth/2,dy:r.y+r.height/2-innerHeight/2,height:r.height,pointer:getComputedStyle(el).pointerEvents};
 });
 assert.ok(Math.abs(check.dx)<1&&Math.abs(check.dy)<1&&check.height<80,JSON.stringify(check));
 assert.equal(check.pointer,'none');
 await reader.getByRole('button',{name:'关闭阅读面板'}).click();
 const before=await reader.locator('.reader-pagination>span').textContent();
 await reader.locator('.reader-surface').focus();
 await page.keyboard.press('ArrowRight');
 await page.waitForFunction(text=>document.querySelector('.reader-pagination>span')?.textContent!==text,before,{timeout:2000});
 await notice.waitFor({state:'hidden',timeout:3800});
 const ms=await elapsed;assert.ok(ms>=2600&&ms<3600,String(ms));
 console.log('PASS centered fullscreen layout notice',check,ms);
 await page.mouse.move(10,10);
 await reader.getByRole('button',{name:'退出全屏',exact:true}).click();
 await reader.getByRole('button',{name:'全屏阅读',exact:true}).waitFor();
 await reader.locator('.reader-page[data-reader-slot="2"] iframe').evaluate(f=>f.contentDocument.body.focus());await reader.locator('.reader-surface').click({position:{x:450,y:150}});await page.keyboard.press('Control+f');await reader.getByRole('textbox',{name:'搜索书中内容',exact:true}).waitFor();await page.keyboard.press('Escape');await reader.locator('.reader-surface').focus();await page.keyboard.press('Control+b');await reader.getByRole('button',{name:'书签',exact:true}).click();await reader.getByRole('button',{name:'删除书签',exact:true}).waitFor();await reader.getByRole('button',{name:'更多阅读操作',exact:true}).click();await reader.getByRole('button',{name:'我的账户',exact:true}).click();await page.getByRole('link',{name:'管理用户账户',exact:true}).click();await page.getByRole('dialog',{name:'结束直接阅读',exact:true}).waitFor({timeout:6000});assert.equal(new URL(page.url()).pathname,'/read','Admin navigation must first offer the reading exit flow');await page.getByRole('button',{name:'返回阅读',exact:true}).click();await page.screenshot({path:'artifacts/private-direct-reader.png'});console.log('PASS shelf EPUB preview/private upload, direct reader without 3D, scoped search/bookmark shortcuts.');}finally{await browser.close();await server.stop();}
