import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';

function makePdf(){
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << >> /Contents 4 0 R >>',
  '<< /Length 21 >>\nstream\n0 0 1 rg 4 4 50 50 re\nendstream',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << >> /Contents 6 0 R >>',
  '<< /Length 22 >>\nstream\n1 0 0 rg 4 4 50 50 re f\nendstream'
 ];
 let data='%PDF-1.7\n%'+'.'.repeat(75000)+'\n';
 const positions=objects.map((object,index)=>{
  const position=data.length;
  data+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  return position;
 });
 const start=data.length;
 data+='xref\n0 '+(positions.length+1)+'\n0000000000 65535 f \n';
 for(const position of positions)data+=String(position).padStart(10,'0')+' 00000 n \n';
 return Buffer.from(data+'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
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
const pdf=makePdf(),audio=makeAudio(),course='1'.repeat(32),first='2'.repeat(32),second='3'.repeat(32);
const pdfRanges=[],progress=new Map();
let imported=false;
const origin='https://fixture.example',folder='/课程资料';
const stub=(kind,id,bytes)=>({
 kind,bytes,available:true,url:'/api/series/chapters/'+id+'/media/'+kind,
 progress:progress.get(id+kind)||{position:0,complete:false,revision:0}
});
async function handle(route){
 const request=route.request(),{pathname}=new URL(request.url());
 if(pathname==='/api/series')return route.fulfill({json:{origins:[origin],items:imported?[{id:course,title:'课程样书',author:'测试作者',chapters:2,completed:0}]:[]}});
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
  {id:second,title:'第二讲',number:2,pdf:null,audio:stub('audio',second,audio.length)}
 ]}});
 const [,id,kind]=/chapters\/([^/]+)\/media\/(pdf|audio)$/.exec(pathname)||[];
 if(kind){
  const bytes=kind==='pdf'?pdf:audio,match=/^bytes=(\d+)-(\d*)$/.exec(request.headers()['range']||'');
  const start=Number(match?.[1]||0),end=Math.min(Number(match?.[2]||bytes.length-1),bytes.length-1);
  if(kind==='pdf')pdfRanges.push([start,end]);
  return route.fulfill({status:match?206:200,body:bytes.subarray(start,end+1),headers:{
   'content-type':kind==='pdf'?'application/pdf':'audio/wav','accept-ranges':'bytes','content-range':'bytes '+start+'-'+end+'/'+bytes.length
  }});
 }
 const write=/chapters\/([^/]+)\/progress$/.exec(pathname);
 if(write){
  const {kind,...value}=request.postDataJSON(),key=write[1]+kind,old=progress.get(key);
  if((old?.revision??0)!==value.revision)return route.fulfill({status:409,json:{error:{code:'REVISION_CONFLICT'}}});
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
 await page.getByRole('link',{name:'专栏',exact:true}).click();
 await page.getByRole('button',{name:'导入专栏'}).click();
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
 await expect(page.getByRole('img',{name:'PDF 第 1 页'})).toBeVisible({timeout:20000});
 await expect.poll(()=>pdfRanges.length).toBeGreaterThan(1);
 await page.getByRole('button',{name:'下一页'}).click();
 await expect(page.getByRole('img',{name:'PDF 第 2 页'})).toBeVisible();
 await expect.poll(()=>progress.get(first+'pdf')?.position).toBe(2);
 await page.getByRole('button',{name:'播放音频'}).click();
 const player=page.getByRole('complementary',{name:'专栏播放器'});
 await expect(player.getByRole('button',{name:'暂停专栏'})).toBeVisible();
 await expect(player.getByRole('slider',{name:'音频进度'})).toBeEnabled();
 await player.getByRole('combobox',{name:'播放倍速'}).selectOption('1.5');
 await expect.poll(()=>page.locator('[data-series-audio]').evaluate(node=>node.playbackRate)).toBe(1.5);
 await player.getByRole('slider',{name:'音频进度'}).press('ArrowRight');
 await expect.poll(()=>progress.get(first+'audio')?.position).toBeGreaterThan(0);
 await page.getByRole('navigation',{name:'主导航'}).getByRole('link',{name:'书库',exact:true}).click();
 await expect(player.getByRole('link',{name:'第一讲'})).toBeVisible();
 await player.getByRole('checkbox',{name:'连续播放'}).check();
 await expect(player.getByRole('link',{name:'第二讲'})).toBeVisible({timeout:15000});
 const mobileContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 const phone=await open(mobileContext);
 await phone.goto(server.base+'/series?series='+course+'&chapter='+first);
 await expect(phone.getByRole('img',{name:'PDF 第 2 页'})).toBeVisible({timeout:20000});
 await phone.getByRole('button',{name:'全部章节'}).click();
 await phone.getByRole('dialog',{name:'全部章节'}).getByRole('link',{name:/第二讲/}).click();
 await expect(phone.getByRole('button',{name:'播放音频'})).toBeVisible();
 await expect(phone.getByRole('img',{name:/PDF 第/})).toHaveCount(0);
 assert(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 await page.screenshot({path:server.root+'/series-player.png'});
 await phone.screenshot({path:server.root+'/series-mobile.png'});
 console.log('PASS private series browser import, PDF ranges and page restore, audio seek/speed/autoplay across routes, mobile chapter list.');
}finally{await browser.close();await server.stop();}
