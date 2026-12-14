import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';

function makePdf(long=false){
 const colors='0 1 0 rg 0 21000 400 1000 re f\n1 0 0 rg 0 0 400 1000 re f\n';
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << >> /Contents 4 0 R >>',
  '<< /Length 21 >>\nstream\n0 0 1 rg 4 4 50 50 re\nendstream',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << >> /Contents 6 0 R >>',
  '<< /Length 22 >>\nstream\n1 0 0 rg 4 4 50 50 re f\nendstream'
 ];
 if(long)objects.splice(1,5,
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 22000] /Resources << >> /Contents 4 0 R >>',
  '<< /Length '+colors.length+' >>\nstream\n'+colors+'endstream');
 let data='%PDF-1.7\n%'+'.'.repeat(75000)+'\n';
 const positions=objects.map((object,index)=>{
  const position=data.length;
  data+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  return position;
 });
 const start=data.length;
 data+='xref\n0 '+(positions.length+1)+'\n0000000000 65535 f \n';
 for(const position of positions)data+=String(position).padStart(10,'0')+' 00000 n \n';
 return Buffer.from(data+'trailer\n<< /Size '+(positions.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
}

function makeAudio(){
 const rate=8000,frames=rate*7,bytes=frames*2,buffer=Buffer.alloc(44+bytes);
 buffer.write('RIFF',0);buffer.writeUInt32LE(bytes+36,4);buffer.write('WAVEfmt ',8);
 buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);
 buffer.writeUInt32LE(rate,24);buffer.writeUInt32LE(rate*2,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);
 buffer.write('data',36);buffer.writeUInt32LE(bytes,40);
 return buffer;
}

const server=await startLocalCloudflare();
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||
 (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined),headless:true});
const pdf=makePdf(),longPdf=makePdf(true),audio=makeAudio(),course='1'.repeat(32),first='2'.repeat(32),second='3'.repeat(32),third='4'.repeat(32);
const directoryExamples=Array.from({length:120},(_,index)=>{
 const number=index+4;
 return {id:(1000+number).toString(16).padStart(32,'0'),number,
  title:number===94?'流程、清单和经验库：如何把协作过程拆成一套能持续更新的记录方法':`目录样例第 ${number} 讲`,pdf:null,audio:null};
});
const pdfRanges=[],progress=new Map();
let imported=false,audioConflicts=0;
const origin='https://fixture.example',folder='/课程资料';
const stub=(kind,id,bytes)=>({
 kind,bytes,available:true,url:'/api/series/chapters/'+id+'/media/'+kind,
 progress:progress.get(id+kind)||{position:0,complete:false,revision:0}
});
async function handle(route){
 const request=route.request(),{pathname}=new URL(request.url());
 if(pathname==='/api/series')return route.fulfill({json:{canImport:true,items:imported?[{id:course,title:'课程样书',author:'测试作者',chapters:2,completed:0}]:[]}});
 if(pathname.endsWith('/browse')){
  const input=request.postDataJSON();
  assert.equal(input.origin,origin);
  assert.equal(input.username,'fixture-reader');
  return route.fulfill({json:input.folder==='/'?{folders:[{path:folder,name:'课程资料'}],mediaCount:0}:{folders:[],mediaCount:3}});
 }
 if(pathname.endsWith('/preview'))return route.fulfill({json:{id:'test-preview',title:'课程资料',author:'测试作者',folder,changed:null,groups:[
  {key:'part-1',title:'第一讲',number:1,choice:null,files:[
   {name:'第一讲.pdf',path:folder+'/第一讲.pdf',kind:'pdf',bytes:pdf.length},
   {name:'第一讲 (1).pdf',path:folder+'/第一讲 (1).pdf',kind:'pdf',bytes:pdf.length},
   {name:'第一讲.mp3',path:folder+'/第一讲.mp3',kind:'audio',bytes:audio.length}
  ]},
  {key:'part-2',title:'第二讲',number:2,choice:{pdf:null,audio:folder+'/第二讲.mp3'},
   files:[{name:'第二讲.mp3',path:folder+'/第二讲.mp3',kind:'audio',bytes:audio.length}]}
 ]}});
 if(pathname.endsWith('/import')){
  const input=request.postDataJSON();
  assert.equal(input.title,'课程样书');
  assert.deepEqual(input.choices['part-1'],{pdf:folder+'/第一讲.pdf',audio:folder+'/第一讲.mp3'});
  imported=true;return route.fulfill({json:{id:course}});
 }
 if(pathname==='/api/series/'+course)return route.fulfill({json:{id:course,title:'课程样书',author:'测试作者',chapters:[
  {id:first,title:'第一讲',number:1,pdf:stub('pdf',first,pdf.length),audio:stub('audio',first,audio.length)},
  {id:second,title:'第二讲',number:2,pdf:null,audio:stub('audio',second,audio.length)},
  {id:third,title:'长页',number:3,pdf:stub('pdf',third,longPdf.length),audio:null},
  ...directoryExamples
 ]}});
 const [,id,kind]=/chapters\/([^/]+)\/media\/(pdf|audio)$/.exec(pathname)||[];
 if(kind){
  const bytes=kind==='pdf'?(id===third?longPdf:pdf):audio,match=/^bytes=(\d+)-(\d*)$/.exec(request.headers()['range']||'');
  const start=Number(match?.[1]||0),end=Math.min(Number(match?.[2]||bytes.length-1),bytes.length-1);
  if(kind==='pdf')pdfRanges.push([start,end]);
  return route.fulfill({status:match?206:200,body:bytes.subarray(start,end+1),headers:{
   'content-type':kind==='pdf'?'application/pdf':'audio/wav','accept-ranges':'bytes','content-range':'bytes '+start+'-'+end+'/'+bytes.length
  }});
 }
 const write=/chapters\/([^/]+)\/progress$/.exec(pathname);
 if(write){
  const {kind,...value}=request.postDataJSON(),key=write[1]+kind,old=progress.get(key);
  if((old?.revision??0)!==value.revision){
   if(kind==='audio')audioConflicts++;
   return route.fulfill({status:409,json:{error:{code:'REVISION_CONFLICT'}}});
  }
  progress.set(key,{...value,revision:value.revision+1});
  return route.fulfill({json:progress.get(key)});
 }
 throw Error('Unexpected fixture request: '+pathname+' '+id);
}

try{
 const account={email:'series-browser@example.test',name:'专栏测试',password:'Series-browse-fixture-123'};
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 const headers={origin:server.base};
 assert.equal((await context.request.post(server.base+'/api/admin/bootstrap',{
  headers:{...headers,'x-bootstrap-secret':'isolated-browser-bootstrap'},data:account
 })).status(),201);
 async function open(ctx){
  assert.equal((await ctx.request.post(server.base+'/api/auth/sign-in/email',{headers,data:account})).status(),200);
  await ctx.route('**/api/series**',handle);
  return ctx.newPage();
 }
 const page=await open(context),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(server.base+'/bookshelf');
 await expect(page.getByRole('button',{name:'添加 / 导入书籍'})).toBeEnabled();
 await page.getByRole('button',{name:'专栏',exact:true}).click();
 await expect(page).toHaveURL(/manageTab=series/);
 await page.getByRole('button',{name:'导入专栏'}).click();
 const address=page.getByLabel('OpenList 地址',{exact:true});
 assert.equal(await address.getAttribute('type'),'url');
 assert.equal(await address.inputValue(),'');
 await address.fill(origin+'/');
 await page.getByLabel('账号',{exact:true}).fill('fixture-reader');
 await page.getByLabel('密码',{exact:true}).fill('fixture-password');
 await page.getByRole('button',{name:'连接',exact:true}).click();
 await page.getByRole('button',{name:'课程资料',exact:true}).click();
 await page.getByRole('button',{name:'预览 3 个文件'}).click();
 await page.getByLabel('专栏标题').fill('课程样书');
 await expect(page.getByRole('button',{name:'确认导入'})).toBeDisabled();
 await page.getByRole('combobox',{name:'PDF',exact:true}).selectOption(folder+'/第一讲.pdf');
 await page.getByRole('combobox',{name:'音频',exact:true}).selectOption(folder+'/第一讲.mp3');
 await page.getByRole('button',{name:'确认导入'}).click();
 await expect(page.getByRole('heading',{name:'课程样书',exact:true})).toBeVisible();
 const firstPage=page.getByRole('img',{name:'PDF 第 1 页'});
 await expect(firstPage).toBeVisible({timeout:20000});
 await expect.poll(()=>pdfRanges.length).toBeGreaterThan(1);
 const player=page.getByRole('complementary',{name:'专栏播放器'});
 const playButton=player.getByRole('button',{name:'播放音频'});
 await expect(playButton).toBeInViewport();
 await expect(firstPage).toBeInViewport();
 await expect(page.getByRole('heading',{name:/001.*第一讲/})).toBeInViewport();
 await expect(page.getByRole('complementary',{name:'音乐播放器'})).toBeHidden();
 const paperWidth=()=>firstPage.evaluate(node=>node.getBoundingClientRect().width);
 await expect.poll(paperWidth).toBeCloseTo(740,0);
 await page.setViewportSize({width:1920,height:900});
 await expect.poll(paperWidth).toBeCloseTo(740,0);
 const zoom=page.getByLabel('缩放');
 await expect(zoom).toHaveValue('reading');
 await zoom.selectOption('fit');
 await expect.poll(paperWidth).toBeGreaterThan(800);
 await zoom.selectOption('reading');
 await expect.poll(paperWidth).toBeCloseTo(740,0);
 const readerBounds=page.locator('[data-series-detail]');
 assert((await readerBounds.boundingBox()).height+6<=(await player.boundingBox()).y+1);
 await page.getByRole('button',{name:'专栏更多操作'}).click();
 await expect(page.getByRole('menuitem',{name:'重新扫描'})).toBeVisible();
 await page.keyboard.press('Escape');
 await playButton.click();
 await expect(player.getByRole('button',{name:'暂停专栏'})).toBeVisible();
 const audioElement=page.locator('[data-series-audio]');
 const initialSource=await audioElement.evaluate(node=>node.currentSrc);
 await page.getByRole('button',{name:'下一页'}).click();
 await expect(page.getByRole('img',{name:'PDF 第 2 页'})).toBeVisible();
 await expect.poll(()=>progress.get(first+'pdf')?.position).toBe(2);
 assert.equal(await audioElement.evaluate(node=>node.currentSrc),initialSource);
 await expect(player.getByRole('button',{name:'暂停专栏'})).toBeVisible();
 await page.getByRole('button',{name:'PDF 更多操作'}).click();
 await page.getByRole('menuitem',{name:'标为读完',exact:true}).click();
 await expect.poll(()=>progress.get(first+'pdf')?.complete).toBe(true);
 await expect(player.getByRole('slider',{name:'音频进度'})).toBeEnabled();
 await player.getByRole('combobox',{name:'播放倍速'}).selectOption('1.5');
 await expect.poll(()=>page.locator('[data-series-audio]').evaluate(node=>node.playbackRate)).toBe(1.5);
 await player.getByRole('slider',{name:'音频进度'}).press('ArrowRight');
 await expect.poll(()=>progress.get(first+'audio')?.position).toBeGreaterThan(0);
 await player.getByRole('button',{name:'音频更多操作'}).click();
 await player.getByRole('menuitem',{name:'停止播放'}).click();
 await playButton.click();
 await expect(player.getByRole('slider',{name:'音频进度'})).toBeEnabled();
 await audioElement.evaluate(node=>{node.currentTime=4.2;});
 await expect.poll(()=>audioConflicts>0||(progress.get(first+'audio')?.position??0)>=4.2).toBe(true);
 assert.equal(audioConflicts,0,'Closing and reopening a chapter must keep the latest playback revision');
 await player.getByRole('button',{name:'暂停专栏'}).click();
 const cloudProgress={position:1.2,complete:false,revision:progress.get(first+'audio').revision+5};
 progress.set(first+'audio',cloudProgress);
 await audioElement.evaluate(node=>{node.currentTime=5;});
 await expect(player.getByRole('alert')).toContainText('云端进度已更新');
 assert.deepEqual(progress.get(first+'audio'),cloudProgress);
 await player.getByRole('button',{name:'同步云端进度'}).click();
 await expect.poll(()=>audioElement.evaluate(node=>node.currentTime)).toBeCloseTo(1.2,1);
 await expect(player.getByRole('alert')).toHaveCount(0);
 await player.getByRole('button',{name:'继续播放专栏'}).click();
 await page.getByRole('navigation',{name:'主导航'}).getByRole('link',{name:'书库',exact:true}).click();
 await expect(player.getByRole('link',{name:'第一讲'})).toBeVisible();
 await player.getByRole('button',{name:'音频更多操作'}).click();
 await player.getByRole('menuitem',{name:'连续播放'}).click();
 await expect(player.getByRole('link',{name:'第二讲'})).toBeVisible({timeout:15000});
 const directoryPage=await context.newPage();
 const chapter94=directoryExamples.find(chapter=>chapter.number===94);
 await directoryPage.goto(server.base+'/series?series='+course+'&chapter='+chapter94.id);
 const directory=directoryPage.getByRole('complementary',{name:'全部章节'});
 const active=directory.locator('a[aria-current="page"]');
 await expect(active).toContainText(chapter94.title);
 await expect(active).toBeInViewport();
 const directorySearch=directory.getByRole('searchbox',{name:'搜索章节'});
 const directoryScroll=directory.locator('ol').locator('..');
 const scrolled=await directoryScroll.evaluate(node=>node.scrollTop);
 assert(scrolled>1000);
 const rowLayout=await active.evaluate(row=>{
  const number=row.children[0],title=row.children[1];
  const range=document.createRange();range.selectNodeContents(number);
  const titleStyle=getComputedStyle(title);
  return {numberLines:range.getClientRects().length,titleHeight:title.clientHeight,lineHeight:parseFloat(titleStyle.lineHeight)};
 });
 assert.equal(rowLayout.numberLines,1);
 assert(rowLayout.titleHeight<=Math.ceil(rowLayout.lineHeight*2));
 await directorySearch.fill('没有这本内容');
 await expect(directory.getByRole('status')).toHaveText('没有匹配的章节');
 await directorySearch.fill('经验库');
 await expect(directory.getByRole('link')).toHaveCount(1);
 await directorySearch.clear();
 await expect.poll(()=>directoryScroll.evaluate(node=>node.scrollTop)).toBe(scrolled);
 await directory.getByRole('link',{name:/095/}).click();
 await expect(directoryPage.getByRole('heading',{name:/095/})).toBeVisible();
 await expect(active).toContainText('095');
 await expect.poll(()=>directoryScroll.evaluate(node=>node.scrollTop)).toBe(scrolled);
 await directorySearch.fill('094');
 await expect(directory.getByRole('link')).toHaveCount(1);
 await directory.getByRole('link',{name:/094/}).click();
 await expect(directoryPage.getByRole('heading',{name:/094/})).toBeVisible();
 await expect(directorySearch).toHaveValue('094');
 const mobileContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,deviceScaleFactor:3});
 const phone=await open(mobileContext);
 progress.set(first+'audio',{position:3.4,complete:false,revision:progress.get(first+'audio').revision+1});
 await phone.goto(server.base+'/series?series='+course+'&chapter='+first);
 await expect(phone.getByRole('img',{name:'PDF 第 2 页'})).toBeVisible({timeout:20000});
 const phonePlayer=phone.getByRole('complementary',{name:'专栏播放器'});
 await expect(phonePlayer.getByRole('button',{name:'播放音频'})).toBeInViewport();
 await phonePlayer.getByRole('button',{name:'播放音频'}).click();
 await expect.poll(()=>phone.locator('[data-series-audio]').evaluate(node=>node.currentTime),{timeout:2000}).toBeGreaterThan(3.3);
 await phonePlayer.getByRole('button',{name:'暂停专栏'}).click();
 await phonePlayer.getByRole('button',{name:'音频更多操作'}).click();
 await phonePlayer.getByRole('menuitem',{name:'停止播放'}).click();
 await phone.getByRole('button',{name:'全部章节'}).click();
 await phone.getByRole('dialog',{name:'全部章节'}).getByRole('link',{name:/第二讲/}).click();
 await expect(phone.getByRole('button',{name:'播放音频'})).toBeVisible();
 await expect(phone.getByRole('img',{name:/PDF 第/})).toHaveCount(0);
 assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await phone.getByRole('button',{name:'全部章节'}).click();
 const chapterDialog=phone.getByRole('dialog',{name:'全部章节'});
 await expect(chapterDialog.locator('a[aria-current="page"]')).toContainText('第二讲');
 await chapterDialog.getByRole('searchbox',{name:'搜索章节'}).fill('００３');
 await expect(chapterDialog.getByRole('link')).toHaveCount(1);
 await chapterDialog.getByRole('link',{name:/长页/}).click();
 const longPage=phone.getByRole('img',{name:'PDF 第 1 页'});
 await expect(longPage).toBeVisible({timeout:20000});
 assert(await longPage.evaluate(node=>[...node.querySelectorAll('canvas'),...(node instanceof HTMLCanvasElement?[node]:[])].every(canvas=>canvas.height<=2048)),
  'A long PDF must not allocate a canvas as tall as the entire page');
 const readingPosition=phone.getByRole('slider',{name:'本页阅读位置'});
 await expect(readingPosition).toBeVisible();
 await expect(phone.getByRole('button',{name:'下一页'})).toHaveCount(0);
 const tiles=longPage.locator('canvas');
 const color=canvas=>{
  const sample=document.createElement('canvas').getContext('2d');
  sample.drawImage(canvas,Math.floor(canvas.width/2),10,1,1,0,0,1,1);
  return Array.from(sample.getImageData(0,0,1,1).data);
 };
 await expect.poll(()=>tiles.first().evaluate(color)).toEqual([0,255,0,255]);
 assert(await tiles.first().evaluate(canvas=>canvas.width/canvas.getBoundingClientRect().width)>=2.9);
 await readingPosition.press('Home');
 await readingPosition.press('ArrowRight');
 for(let count=0;count<3;count++)await readingPosition.press('PageUp');
 const visualAnchor=()=>longPage.evaluate(node=>{
  const toolbar=node.parentElement.parentElement.querySelector('header');
  const rect=node.getBoundingClientRect();
  return (toolbar.getBoundingClientRect().bottom-rect.top)/rect.height;
 });
 await expect.poll(visualAnchor).toBeGreaterThan(.2);
 const anchor=await visualAnchor();
 const phoneZoom=phone.getByLabel('缩放');
 const initialCanvas=await tiles.first().evaluate(canvas=>canvas.width);
 await phoneZoom.selectOption('1.25');
 await expect.poll(()=>tiles.first().evaluate(canvas=>canvas.width)).toBeGreaterThan(initialCanvas);
 await expect.poll(async()=>Math.abs(await visualAnchor()-anchor)).toBeLessThan(.01);
 await phoneZoom.selectOption('reading');
 await expect.poll(async()=>Math.abs(await visualAnchor()-anchor)).toBeLessThan(.01);
 await phone.reload();
 await expect(longPage).toBeVisible();
 await expect.poll(async()=>Math.abs(await visualAnchor()-anchor)).toBeLessThan(.02);
 await readingPosition.press('End');
 await expect.poll(async()=>{
  const index=await tiles.evaluateAll(nodes=>nodes.map(node=>node.offsetTop).reduce((last,top,i,all)=>top>all[last]?i:last,0));
  return tiles.nth(index).evaluate(color);
 }).toEqual([255,0,0,255]);
 assert(await tiles.count()<=5);
 assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 await page.screenshot({path:server.root+'/series-player.png'});
 await phone.screenshot({path:server.root+'/series-mobile.png'});
 console.log('PASS private series import, 1440/1920/390px reading layout, zoom anchoring and restore, uninterrupted audio and progress recovery, chapter directory.');
}finally{await browser.close();await server.stop();}
