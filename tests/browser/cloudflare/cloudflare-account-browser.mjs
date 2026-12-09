import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
export async function openAccount(page){
 await page.getByRole('button',{name:'账户与资料'}).click();
 await page.getByRole('menuitem',{name:'我的账户',exact:true}).click();
 return page.getByRole('dialog',{name:'阅读账户'});
}
export async function accountChecks(browser,server){
 const context=await browser.newContext({viewport:{width:1366,height:900}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.base);await page.getByRole('heading',{name:/独自阅读/}).waitFor();
 await openAccount(page);await page.getByText(/账号由管理员创建/).waitFor();await page.screenshot({path:`${server.root}/account.png`});await page.getByRole('dialog',{name:'阅读账户'}).getByRole('button',{name:'关闭',exact:true}).click();
 const bootstrap=await context.request.post(`${server.base}/api/admin/bootstrap`,{headers:{origin:server.base,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:{email:'browser-admin@example.com',name:'测试管理员',password:'Browser-admin-password-123'}});assert.equal(bootstrap.status(),201,await bootstrap.text());
 const dialog=await openAccount(page);await dialog.getByLabel('邮箱',{exact:true}).fill('browser-admin@example.com');await dialog.getByLabel('密码',{exact:true}).fill('Browser-admin-password-123');await dialog.getByRole('button',{name:'登录',exact:true}).click();await page.getByRole('heading',{name:'书房',exact:true}).waitFor();if(!await dialog.isVisible())await openAccount(page);await page.getByRole('link',{name:'管理用户账户 →'}).waitFor();assert.equal(await page.getByLabel('当前密码').inputValue(),'');
 await page.getByRole('link',{name:'管理用户账户 →'}).click();await page.getByRole('heading',{name:'创建读者账号'}).waitFor();
 for(let i=0;i<10;i++){await page.getByLabel('邮箱',{exact:true}).fill(`browser-reader-${i}@example.com`);await page.getByLabel('用户名',{exact:true}).fill(`测试读者 ${i}`);await page.getByLabel('初始密码',{exact:true}).fill('Browser-reader-password-123');await page.getByRole('button',{name:'创建账号',exact:true}).click();await page.getByText(`browser-reader-${i}@example.com`,{exact:false}).waitFor();assert.equal(await page.getByLabel('初始密码').inputValue(),'');}
 await page.screenshot({path:`${server.root}/admin.png`,fullPage:true});assert.deepEqual(errors,[]);return {context,page};
}
if(process.argv[1]?.endsWith('cloudflare-account-browser.mjs')){const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});try{await accountChecks(browser,server);console.log('Real Worker account UI: administrator bootstrap, cookie login, ten users and cleared passwords passed.');}finally{await browser.close();await server.stop();}}
