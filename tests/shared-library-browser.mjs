import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from './cloudflare-local.mjs';
import {makeReaderZip,readerEntries} from './helpers/reader-fixtures.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const admin=await browser.newContext(),headers={origin:server.base};
 let r=await admin.request.post(server.base+'/api/admin/bootstrap',{headers:{...headers,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:{email:'admin@example.com',name:'Admin',password:'Admin-password-123'}});assert.equal(r.status(),201);
 await admin.request.post(server.base+'/api/auth/sign-in/email',{headers,data:{email:'admin@example.com',password:'Admin-password-123'}});
 for(const name of ['alice','bob'])assert.equal((await admin.request.post(server.base+'/api/admin/users',{headers,data:{email:name+'@example.com',name,password:'Reader-password-123'}})).status(),201);
 const alice=await browser.newContext({viewport:{width:1440,height:1000}}),bob=await browser.newContext({viewport:{width:1280,height:900}});
 for(const [ctx,name] of [[alice,'alice'],[bob,'bob']])await ctx.request.post(server.base+'/api/auth/sign-in/email',{headers,data:{email:name+'@example.com',password:'Reader-password-123'}});
 const page=await alice.newPage();await page.goto(server.base+'/library');
 await page.getByRole('heading',{name:'共享书库',exact:true}).waitFor({timeout:5000});
 const zip=await makeReaderZip(readerEntries());
 await page.getByLabel('上传 EPUB 文件').setInputFiles({name:'共享样书.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});
 await page.getByLabel('确认书名').fill('共享回归样书');await page.getByLabel('确认作者').fill('本地测试作者');
 await page.getByLabel('确认分享').check();await page.getByRole('button',{name:'确认上传',exact:true}).click();
 const card=page.getByRole('article').filter({has:page.getByRole('heading',{name:'共享回归样书'})});await card.waitFor({timeout:20000});
 await card.getByRole('button',{name:'删除文件',exact:true}).waitFor();
 const bp=await bob.newPage();await bp.goto(server.base+'/library');const bc=bp.getByRole('article').filter({has:bp.getByRole('heading',{name:'共享回归样书'})});await bc.waitFor();assert.equal(await bc.getByRole('button',{name:'删除文件',exact:true}).count(),0);
 await bc.getByRole('button',{name:'打开阅读',exact:true}).click();await bp.getByText('已选《共享回归样书》',{exact:true}).waitFor();await bp.getByRole('button',{name:/回到自己的书房/}).click();
 const reader=bp.getByRole('region',{name:'本次书籍阅读'});await reader.getByRole('button',{name:'使用此版本',exact:true}).click();await reader.locator('.reader-page iframe').first().waitFor({timeout:20000});
 const ap=await admin.newPage();await ap.goto(server.base+'/admin/users');await ap.getByRole('tab',{name:'EPUB 文件',exact:true}).click();await ap.getByRole('heading',{name:'共享 EPUB 文件',exact:true}).waitFor();
 await card.getByRole('button',{name:'删除文件',exact:true}).click();await page.getByLabel('输入文件名确认').fill('共享样书.epub');await page.getByRole('button',{name:'确认删除文件',exact:true}).click();await card.waitFor({state:'detached'});
 await bp.screenshot({path:server.root+'/shared-reader.png'});
 assert.ok(await reader.locator('.reader-page iframe').count()>0,'Downloaded local reading survives shared version removal');
 console.log('PASS shared upload, cross-account reading, owner deletion, admin management and preserved local reading. '+server.root);
}finally{await browser.close();await server.stop();}
