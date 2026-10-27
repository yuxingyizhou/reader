import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from './cloudflare-local.mjs';
const s=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}}),headers={origin:s.base},account={email:'cover-app@example.com',name:'封面验证',password:'Cover-app-password-123'};
 assert.equal((await ctx.request.post(s.base+'/api/admin/bootstrap',{headers:{...headers,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:account})).status(),201);await ctx.request.post(s.base+'/api/auth/sign-in/email',{headers,data:account});
 const rpc=async(method,args={})=>{const r=await ctx.request.post(s.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200);return(await r.json()).data;};await rpc('bootstrap_profile');
 const entry=await rpc('add_shelf_entry',{p_metadata:{title:'本站封面样书',author:'封面作者',isbn:null,coverUrl:'https://covers.openlibrary.org/b/id/12-L.jpg',intro:null,sourceUrl:null},p_status:'want'});
 const file=resolve(s.root,'cover.png');await writeFile(file,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));const key='covers/'+entry.id+'/seed';
 const cli=args=>{const r=spawnSync(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),...args,'--config',s.config,'--persist-to',s.persist],{encoding:'utf8',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});assert.equal(r.status,0,r.stdout+r.stderr);};
 cli(['r2','object','put','reader-epub-library/'+key,'--local','--file',file,'--content-type','image/png']);cli(['d1','execute','DB','--local','--command',`UPDATE book_covers SET state='ready',object_key='${key}',mime='image/png',bytes=70,saved_at=1 WHERE entry_id='${entry.id}'`]);
 const page=await ctx.newPage(),external=[];page.on('request',r=>{if(/covers.openlibrary.org|res.weread.qq.com|qpic.cn|jisuapi/.test(r.url()))external.push(r.url());});await page.goto(s.base+'/bookshelf');await page.getByRole('img',{name:'本站封面样书 封面',exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.book-cover img')?.naturalWidth>0);const image=await ctx.request.get(s.base+entry.localCoverUrl);assert.equal(image.status(),200);assert.match(image.headers()['cache-control'],/private/);
 await page.goto(s.base+'/admin/users');await page.getByRole('tab',{name:'封面',exact:true}).click();await page.getByRole('button',{name:'一键匹配并下载封面',exact:true}).waitFor();await page.getByRole('img',{name:'本站封面样书 封面',exact:true}).waitFor();await page.screenshot({path:'artifacts/book-covers-app-before-delete.png'});
 await page.getByRole('button',{name:'删除封面 本站封面样书',exact:true}).click();await page.getByRole('textbox',{name:'输入完整书名确认'}).fill('本站封面样书');await page.getByRole('button',{name:'确认删除封面',exact:true}).click();await page.getByRole('button',{name:'重新保存封面 本站封面样书',exact:true}).waitFor();assert.equal((await ctx.request.get(s.base+entry.localCoverUrl)).status(),404);await page.getByRole('button',{name:'一键匹配并下载封面',exact:true}).click();await expect(page.getByRole('button',{name:'一键匹配并下载封面',exact:true})).toBeEnabled();assert.equal((await ctx.request.get(s.base+entry.localCoverUrl)).status(),404);
 await page.goto(s.base+'/bookshelf');await page.locator('.text-cover').filter({hasText:'本站封面样书'}).waitFor();await expect(page.getByRole('img',{name:'本站封面样书 封面',exact:true})).toHaveCount(0);assert.deepEqual(external,[]);await page.screenshot({path:'artifacts/book-covers-app-text-fallback.png'});
 console.log('PASS real app R2 image read, admin cover tab/deletion, one-click deleted suppression and shelf text fallback without third-party requests.');
}finally{await browser.close();await s.stop();}
