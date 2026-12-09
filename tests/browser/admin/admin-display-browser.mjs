import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),headers={origin:server.base,'x-bootstrap-secret':'isolated-browser-bootstrap'};
 assert.equal((await context.request.post(server.base+'/api/admin/bootstrap',{headers,data:{email:'display-admin@example.com',name:'管理者',password:'Display-password-123'}})).status(),201);
 assert.equal((await context.request.post(server.base+'/api/auth/sign-in/email',{headers,data:{email:'display-admin@example.com',password:'Display-password-123'}})).status(),200);
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.base+'/admin/users');
 await page.getByRole('tab',{name:/账号/}).waitFor({timeout:4000});
 await page.getByLabel('邮箱',{exact:true}).fill('display-reader@example.com');await page.getByLabel('用户名',{exact:true}).fill('书房读者');await page.getByLabel('初始密码',{exact:true}).fill('Original-password-123');
 const create=page.getByRole('button',{name:'创建账号',exact:true});assert.ok((await create.boundingBox()).height<=52,'Create button stays at the same comfortable size as other actions');
 await create.click();await page.getByText('display-reader@example.com',{exact:true}).waitFor();assert.equal(await page.getByLabel('初始密码').inputValue(),'');await page.getByRole('status').filter({hasText:'已创建'}).waitFor();
 await page.getByRole('button',{name:'重置密码 display-reader@example.com',exact:true}).click();const reset=page.getByRole('dialog',{name:'重置账号密码',exact:true});await reset.getByLabel('新密码',{exact:true}).fill('Changed-password-123');await reset.getByRole('button',{name:'保存新密码',exact:true}).click();await reset.waitFor({state:'detached'});
 const reader=await browser.newContext();assert.equal((await reader.request.post(server.base+'/api/auth/sign-in/email',{headers,data:{email:'display-reader@example.com',password:'Changed-password-123'}})).status(),200);await reader.close();
 await page.getByRole('button',{name:'停用账号 display-reader@example.com',exact:true}).click();const pause=page.getByRole('dialog',{name:'停用读者账号',exact:true});await pause.getByRole('button',{name:'确认停用',exact:true}).click();await pause.waitFor({state:'detached'});await page.getByRole('button',{name:'恢复账号 display-reader@example.com',exact:true}).waitFor();
 await page.getByRole('button',{name:'恢复账号 display-reader@example.com',exact:true}).click();const restore=page.getByRole('dialog',{name:'恢复读者账号',exact:true});await restore.getByRole('button',{name:'确认恢复',exact:true}).click();await restore.waitFor({state:'detached'});
 for(const width of [1280,1440,1920,2550]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No admin overflow at '+width);await page.screenshot({path:server.root+'/admin-accounts-'+width+'.png',fullPage:true});}
 await page.getByRole('tab',{name:/账号/}).focus();await page.keyboard.press('ArrowRight');await page.getByRole('textbox',{name:'查找公共书目',exact:true}).waitFor();assert.equal(await page.getByLabel('初始密码').count(),0,'Account form does not compete with catalogue controls');
 await page.getByRole('tab',{name:'EPUB 文件',exact:true}).click();await page.getByRole('heading',{name:'共享 EPUB 文件',exact:true}).waitFor();await page.getByText('正在整理书库…',{exact:true}).waitFor({state:'detached'});await page.screenshot({path:server.root+'/admin-files.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS admin form sizing, create/reset/status feedback, keyboard tabs, separate catalogue/files and desktop layouts. '+server.root);
}finally{await browser.close();await server.stop();}
