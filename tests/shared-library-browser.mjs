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
 const page=await alice.newPage();await page.goto(server.base+'/library');await page.waitForURL('**/bookshelf#epub-files');await page.getByRole('button',{name:'添加 / 导入书籍',exact:true}).click();await page.getByRole('button',{name:'EPUB',exact:true}).click();
 const cover=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
 const entries=readerEntries({'EPUB/cover.png':cover});
 entries['EPUB/package.opf']=entries['EPUB/package.opf'].replace('</metadata>','<dc:creator>本地测试作者</dc:creator><dc:description>从文件提取的简介。</dc:description><dc:identifier>9787208172036</dc:identifier></metadata>').replace('<manifest>','<manifest><item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/>');
 const zip=await makeReaderZip(entries);await page.getByLabel('上传 EPUB 文件').setInputFiles({name:'私人样书.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await page.getByLabel('确认书名').fill('私人回归样书');assert.equal(await page.getByLabel('确认作者').inputValue(),'本地测试作者');await page.getByText('文件 ISBN 9787208172036',{exact:true}).waitFor();const preview=page.getByRole('img',{name:'EPUB 封面预览'});await preview.waitFor();await page.waitForFunction(()=>document.querySelector('.epub-cover-preview')?.naturalWidth>0);await page.getByLabel('确认保存').check();await page.getByRole('button',{name:'确认上传',exact:true}).click();await page.getByText(/已保存到你的私人书架/).waitFor();await page.getByRole('button',{name:'完成',exact:true}).click();
 const shelfImage=page.getByRole('img',{name:'私人回归样书 封面',exact:true});await shelfImage.waitFor();assert.match(await shelfImage.getAttribute('src'),/^\/api\/book-covers\//);
 await page.waitForFunction(()=>document.querySelector('.book-cover img[alt="私人回归样书 封面"]')?.naturalWidth>0);
 await page.getByRole('button',{name:'查看 私人回归样书',exact:true}).click();await page.getByText('从文件提取的简介。',{exact:true}).waitFor();
 const own=await alice.request.get(server.base+'/api/reader/uploads').then(r=>r.json());assert.equal(own.items.length,1);const file=own.items[0];for(const ctx of [bob,admin]){assert.equal((await ctx.request.get(server.base+'/api/reader/uploads').then(r=>r.json())).items.length,0);assert.equal((await ctx.request.get(server.base+'/api/reader/uploads/'+file.id+'/content')).status(),404);}
 const ap=await admin.newPage();await ap.goto(server.base+'/admin/users');await ap.getByRole('tab',{name:'EPUB 文件',exact:true}).click();await ap.getByRole('heading',{name:'EPUB 文件管理',exact:true}).waitFor();const card=ap.getByRole('article').filter({has:ap.getByRole('heading',{name:'私人回归样书',exact:true})});await card.waitFor();assert.equal(await card.getByRole('button',{name:'打开阅读',exact:true}).count(),0);await card.getByRole('button',{name:'删除文件',exact:true}).click();await ap.getByLabel('输入文件名确认').fill('私人样书.epub');await ap.getByRole('button',{name:'确认删除文件',exact:true}).click();await card.waitFor({state:'detached'});assert.equal((await alice.request.get(server.base+'/api/reader/uploads/'+file.id+'/content')).status(),404);await ap.screenshot({path:server.root+'/private-file-management.png'});
 console.log('PASS retired library redirects to private bookshelf, private upload blocks cross-account reads, admin metadata/delete without body access. '+server.root);
}finally{await browser.close();await server.stop();}
