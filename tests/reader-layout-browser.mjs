import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {startLocalCloudflare} from './cloudflare-local.mjs';
import {makeReaderZip,readerEntries} from './helpers/reader-fixtures.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1920,height:1080},reducedMotion:'reduce'});await context.addInitScript(()=>localStorage.setItem('reading-low-power','true'));
 const headers={origin:server.base};await context.request.post(server.base+'/api/auth/sign-in/anonymous',{headers,data:{}});
 const rpc=async(method,args={})=>{const r=await context.request.post(server.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200);return(await r.json()).data;};
 await rpc('bootstrap_profile');const book=await rpc('add_book',{p_title:'书页与窗口的距离',p_author:'自行编写的测试书'});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.base);
 await page.getByRole('region',{name:/把书读下去/}).waitFor();
 assert.equal(await page.getByRole('heading',{level:1}).count(),1);
 assert.ok(await page.evaluate(()=>document.querySelector('#about').getBoundingClientRect().top>document.querySelector('.home-features').getBoundingClientRect().bottom));
 assert.equal(await page.title(),'朝生暮死 · 安静共读书房');assert.ok(!(await page.locator('body').innerText()).includes('纸间'));
 await page.locator('#about').getByRole('heading',{name:/把书读下去/}).scrollIntoViewIfNeeded();await page.screenshot({path:server.root+'/home-about.png'});
 await page.getByRole('button',{name:/回到自己的书房/}).click();await page.getByRole('button',{name:'选择书籍并开始阅读',exact:true}).click();await page.getByRole('button',{name:new RegExp(book.title)}).click();
 const reader=page.getByRole('region',{name:'本次书籍阅读',exact:true});await page.getByRole('button',{name:'打开电子书',exact:true}).click();await reader.waitFor();assert.equal(await page.locator('#about').count(),0,'Home introduction does not sit underneath an active reading session');
 const zip=await makeReaderZip(readerEntries());await reader.getByLabel('选择 EPUB 文件').setInputFiles({name:'排版验证.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});
 await reader.locator('.reader-page iframe:visible').first().waitFor();await reader.getByRole('button',{name:'阅读设置',exact:true}).click();await reader.getByText('高级排版',{exact:true}).click();assert.equal(await reader.getByRole('checkbox',{name:/仿真翻页/}).isChecked(),false,'First-use default honors reduced motion');
 await reader.getByRole('checkbox',{name:/仿真翻页/}).check();await reader.getByText('卷页动画已开启',{exact:true}).waitFor();await page.waitForTimeout(350);
 await reader.getByRole('button',{name:'关闭阅读面板',exact:true}).click();const before=await reader.locator('.reader-page iframe:visible').first().getAttribute('srcdoc');await reader.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForTimeout(150);assert.ok(await reader.getByRole('button',{name:'下一页',exact:true}).isDisabled(),'The actual reader button stays in its turning state instead of flashing to the next spread');await page.screenshot({path:server.root+'/reader-full-turn.png'});await page.waitForFunction(()=>!document.querySelector('[aria-label="下一页"]')?.disabled);assert.notEqual(await reader.locator('.reader-page iframe:visible').first().getAttribute('srcdoc'),before);
 await page.reload();await page.getByRole('button',{name:'打开电子书',exact:true}).click();await reader.locator('.reader-page iframe:visible').first().waitFor();await reader.getByRole('button',{name:'阅读设置',exact:true}).click();await reader.getByText('高级排版',{exact:true}).click();assert.equal(await reader.getByRole('checkbox',{name:/仿真翻页/}).isChecked(),true,'Manual motion choice persists over a reduced-motion system default');
 await reader.getByRole('button',{name:'关闭阅读面板',exact:true}).click();for(const [width,height] of [[1280,900],[1440,1000],[1920,1080],[2550,1334]]){await page.setViewportSize({width,height});await page.waitForTimeout(650);const box=await reader.locator('.reader-paper-stage').boundingBox();assert.ok(box.width>=Math.min(width*.80,1760),'Book uses desktop width at '+width+': '+box.width);assert.ok(box.height>=Math.min(height*.75,1050),'Book uses desktop height at '+height+': '+box.height);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow at '+width);await reader.locator('.reader-surface').scrollIntoViewIfNeeded();await page.waitForTimeout(100);assert.equal(await page.locator('.music-dock').isVisible(),false,'Music controls must not obscure the enlarged pages');await page.screenshot({path:server.root+'/reader-wide-'+width+'.png'});}
 await reader.getByRole('button',{name:'音乐',exact:true}).click();await page.getByRole('dialog',{name:'网易云音乐'}).waitFor();await page.getByRole('dialog',{name:'网易云音乐'}).getByRole('button',{name:'关闭',exact:true}).click();
 await page.goto(server.base+'/about');await page.getByRole('heading',{name:/把书读下去/,level:1}).waitFor();assert.ok(!(await page.locator('body').innerText()).includes('纸间'));assert.equal(await page.locator('.music-dock').isVisible(),true,'Music dock returns outside the reader');
 assert.deepEqual(errors,[]);console.log('PASS homepage about content/branding, wide pages at four desktop sizes, height reflow and persisted explicit animation override. '+server.root);
}finally{await browser.close();await server.stop();}
