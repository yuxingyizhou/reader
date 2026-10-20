import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import sharp from 'sharp';
import {chromium} from '@playwright/test';
import {startLocalCloudflare} from './cloudflare-local.mjs';
import {makeReaderZip,readerEntries} from './helpers/reader-fixtures.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const baseline='artifacts/reader-pc-layout-baseline';await mkdir(baseline,{recursive:true});
try{
 for(const touch of [false,true]){
  if(touch&&process.env.READER_PC_BASELINE==='write')continue;
  const context=await browser.newContext({viewport:{width:1400,height:1000},hasTouch:touch,deviceScaleFactor:1,reducedMotion:'reduce'});await context.addInitScript(()=>localStorage.setItem('reading-low-power','true'));
  const headers={origin:server.base};await context.request.post(server.base+'/api/auth/sign-in/anonymous',{headers,data:{}});const rpc=async(method,args={})=>{const r=await context.request.post(server.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200);return(await r.json()).data;};
  await rpc('bootstrap_profile');const book=await rpc('add_book',{p_title:'阅读排版验证',p_author:'自行编写'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.base);await page.getByRole('button',{name:/回到自己的书房/}).click();await page.getByRole('button',{name:new RegExp(book.title)}).click();
  const reader=page.getByRole('region',{name:'本次书籍阅读',exact:true});await page.getByRole('button',{name:'读这本书',exact:true}).click();const zip=await makeReaderZip(readerEntries());await reader.getByLabel('选择 EPUB 文件').setInputFiles({name:'layout.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await reader.locator('.reader-page iframe:visible').first().waitFor();await reader.getByRole('button',{name:'全屏阅读',exact:true}).click();await page.waitForFunction(()=>document.body.classList.contains('reader-focus-active'));
  for(const [width,height] of touch?[[1400,1000],[1000,1400],[800,1120],[1120,800]]:[[1440,1000],[2550,1334]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(650);await page.mouse.move(width-4,5);await page.waitForTimeout(80);
   if(!touch){
    const selectors=['.reader-toolbar','.reader-tools','.reader-footer-controls','.reader-paper-stage','.reader-pagination','.reader-progress-control'];const layout=await reader.evaluate((el,selectors)=>Object.fromEntries(selectors.map(s=>{const e=el.querySelector(s),r=e.getBoundingClientRect(),c=getComputedStyle(e);return[s,{x:r.x,y:r.y,width:r.width,height:r.height,font:c.fontSize,gap:c.gap,display:c.display,color:c.color,background:c.background,filter:c.filter}]})),selectors);
    const path=baseline+'/'+width,shot=await reader.screenshot({animations:'disabled',mask:[reader.locator('.reader-compact-title small')]});
    if(process.env.READER_PC_BASELINE==='write'){await writeFile(path+'.json',JSON.stringify(layout));await writeFile(path+'.png',shot);}
    else{assert.deepEqual(layout,JSON.parse(await readFile(path+'.json','utf8')),'Desktop geometry and styles stay unchanged');const a=await sharp(shot).ensureAlpha().raw().toBuffer(),b=await sharp(await readFile(path+'.png')).ensureAlpha().raw().toBuffer();assert.equal(a.length,b.length);const excluded=await reader.evaluate(el=>{const root=el.getBoundingClientRect();return ['.reader-notes-entry','.reader-sync-status'].map(s=>{const r=el.querySelector(s).getBoundingClientRect();return {x:r.x-root.x-2,y:r.y-root.y-2,width:r.width+4,height:r.height+4};});});assert.ok(excluded.every(r=>r.width<=190&&r.height<=52),'Only compact new controls may be excluded from the old pixel baseline');const imageWidth=(await sharp(shot).metadata()).width;let different=0;for(let i=0;i<a.length;i+=4){const x=(i/4)%imageWidth,y=Math.floor((i/4)/imageWidth);if(excluded.some(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height))continue;if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>30)different++;}assert.ok(different/(a.length/4)<.001,'Desktop pixels must stay unchanged outside the clock and compact new notes/sync controls: '+different/(a.length/4));}
   }else{
    assert.equal(await reader.getAttribute('data-page-mode'),height>width?'single':'double','Tablet auto layout follows orientation independently of desktop settings');
    const compact=reader.locator('.reader-tablet-footer');await compact.waitFor();assert.ok((await compact.boundingBox()).height<=64,'Tablet footer must use only one compact row');
    await compact.getByRole('button',{name:'阅读进度与章节',exact:true}).tap();const nextChapter=reader.getByRole('button',{name:'下一章',exact:true});if(await nextChapter.isEnabled())await nextChapter.tap();else await reader.getByRole('button',{name:'上一章',exact:true}).tap();await reader.getByRole('button',{name:'关闭阅读面板',exact:true}).tap();
    const text=await compact.textContent();await compact.getByRole('button',{name:'下一页',exact:true}).tap();await page.waitForFunction(t=>document.querySelector('.reader-tablet-footer')?.textContent!==t,text);
    await reader.getByRole('button',{name:'更多阅读操作',exact:true}).tap();await reader.getByRole('button',{name:'搜索',exact:true}).tap();await reader.getByRole('button',{name:'关闭阅读面板',exact:true}).tap();
    if(width===1400){await compact.getByRole('button',{name:'阅读进度与章节',exact:true}).tap();const slider=reader.getByRole('complementary',{name:'阅读进度与章节'}).getByRole('slider',{name:'全书阅读进度'}),b=await slider.boundingBox(),client=await context.newCDPSession(page);await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width*.6,y:b.y+b.height/2,id:0}]});await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:b.x+b.width*.65,y:b.y+b.height/2,id:0}]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(()=>!document.querySelector('.reader-navigation-panel'));assert.match(await compact.textContent(),/全书约 6[0-9]%/,'Native progress dragging commits on release');}
    const geometry=await reader.evaluate(el=>{const b=s=>el.querySelector(s).getBoundingClientRect();return {book:b('.reader-paper-stage').toJSON(),toolbar:b('.reader-toolbar').toJSON(),footer:b('.reader-tablet-footer').toJSON(),overflow:document.documentElement.scrollWidth>innerWidth};});assert.ok(geometry.book.top>=geometry.toolbar.bottom&&geometry.book.bottom<=geometry.footer.top+2&&!geometry.overflow,JSON.stringify(geometry));
    await page.screenshot({path:server.root+`/tablet-workspace-${width}x${height}.png`});
   }
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS '+(process.env.READER_PC_BASELINE==='write'?'recorded existing desktop geometry and pixels':'unchanged desktop geometry/pixels, compact tablet footer, chapter/progress navigation and retained tools')+' '+server.root);
}finally{await browser.close();await server.stop();}
