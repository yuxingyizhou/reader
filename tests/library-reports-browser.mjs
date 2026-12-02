import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const base=process.env.REPORT_TEST_BASE||'http://localhost:3100',output=new URL('../artifacts/library-reports-browser/',import.meta.url);
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined),headless:true});
const details={rating:5,pages:240,publicationYear:2020,completedDate:'2026-02-28',startedDate:null,category:'文学',tags:[],revision:1,updatedAt:null};
const books=Array.from({length:10},(_,i)=>({id:`book-${i}`,title:`书库年度测试 ${i+1}`,author:i<5?'鲁迅':'伍尔夫',isbn:null,coverUrl:'https://covers.openlibrary.org/b/id/1-M.jpg',intro:null,sourceUrl:null,bookId:null,status:i<7?'read':i===7?'reading':'want',addedAt:'2026-10-28',lastReadAt:null,seconds:3600,externalSeconds:99999,amberCreatedAt:null,source:'manual',details:{...details,completedDate:i===0?null:`2026-${String(i%6+1).padStart(2,'0')}-12`,pages:i===1?null:240,rating:i===2?null:i%2?4:5}}));
const counts={books:10,read:7,reading:1,want:2,articles:0,newsletters:0};
books[7].title='阅读统计超长书名测试：'+('中美相遇，大国外交与晚清兴衰及其背景，').repeat(12);
books.slice(0,7).forEach((book,i)=>{book.author='作者 '+(i+1);});
const overview={books,counts,stats:{},revision:1};
const annual={year:2026,source:'weread',fetchedAt:'2026-10-28T00:00:00Z',totalReadSeconds:93600,readDays:null,months:[3600,7200,null,0,18000,null,null,null,null,null,null,null],daily:[],topBooks:[{id:'wr1',title:'微信年度长书名测试：春夜与群星之间',author:'测试作者',seconds:18000}],summary:[{label:'读完',value:'3本'}],categories:[{name:'文学',seconds:7200}],hourly:[{hour:0,seconds:null},{hour:1,seconds:0},{hour:2,seconds:600}]};
try{
 const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true}),page=await context.newPage(),errors=[],writes=[];
 let saved=null,snapshotRevision=0,postError='',delayYear=0,delayPost=false,failedDetail='';const detailReads=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{const request=route.request(),path=new URL(request.url()).pathname;let data;
  if(request.method()!=='GET')writes.push({path,body:request.postDataJSON()});
  if(path==='/api/readyz')data={status:'ready'};
  else if(path==='/api/session')data={user:{id:'report-owner',email:'fixture@example.test',emailVerified:true,isAnonymous:false,role:'user'},expiresAt:'2030-01-01'};
  else if(path==='/api/rpc'){const {method}=request.postDataJSON();data={data:method==='bootstrap_profile'?{profile:{id:'report-owner',nickname:'测试读者',avatar:'leaf',totalSeconds:0},soloRoomId:'solo'}:method==='shelf_reading_context'?null:method==='my_personal_shelf'?{items:books,total:books.length,page:1,pages:1,pageSize:24,counts:{all:10,...counts}}:null};}
  else if(path==='/api/library/overview')data=overview;
  else if(path==='/api/library/profile')data={displayTitle:'测试者的书库',bio:'',links:[],revision:1};
  else if(path==='/api/library/capabilities')data={semanticSearch:{enabled:false,mode:'unconfigured'}};
  else if(path==='/api/library/content')data={items:[],total:0,page:1,pages:1};
  else if(path==='/api/library/weread/annual'){
   const selected=request.method()==='GET'?Number(new URL(request.url()).searchParams.get('year')):request.postDataJSON().year;
   if(selected===delayYear)await new Promise(resolve=>setTimeout(resolve,750));
   if(request.method()==='POST'){
    if(delayPost)await new Promise(resolve=>setTimeout(resolve,700));
    if(postError)return route.fulfill({status:postError==='DISABLED'?503:409,json:{error:{code:postError}}});
    assert.equal(request.postDataJSON().expectedRevision,snapshotRevision);saved={...annual,year:selected,totalReadSeconds:snapshotRevision?3600:93600};snapshotRevision++;
   }
   if(request.method()==='DELETE'){assert.equal(request.postDataJSON().expectedRevision,snapshotRevision);saved=null;snapshotRevision++;}
   data={report:selected===2026?saved:null,snapshotRevision:selected===2026?snapshotRevision:0};
  }
  else if(path==='/api/library/reading/annual')data={year:Number(new URL(request.url()).searchParams.get('year')),timeSeconds:7200,readDays:2,months:[7200,...Array(11).fill(0)],daily:[{date:'2026-01-01',seconds:7200}],asOf:'2026-10-28T01:00:00Z'};
  else if(path==='/api/bookshelf/config')data={registrationEnabled:true,mailEnabled:false,wereadImportEnabled:true};
  else return route.fulfill({status:404,json:{error:{code:'FIXTURE_NOT_FOUND'}}});
  return route.fulfill({json:data});
 });
 await page.route('**/api/rpc',async route=>{
  const {method,args:{p_entry_id:id}}=route.request().postDataJSON();
  if(method!=='get_personal_shelf_entry')return route.fallback();
  detailReads.push(id);
  if(id==='book-0')await new Promise(resolve=>setTimeout(resolve,650));
  if(id===failedDetail)return route.fulfill({status:503,json:{error:{code:'SERVICE_UNAVAILABLE'}}});
  return route.fulfill({json:{data:books.find(book=>book.id===id)}});
 });
 await page.route('https://covers.openlibrary.org/**',r=>r.abort());
 await page.goto(base+'/bookshelf?experience=manage&manageTab=insights');
 await page.getByRole('heading',{name:'阅读统计',exact:true}).waitFor();
 for(const width of [390,1440]){
  await page.setViewportSize({width,height:844});
  const shelf=page.getByRole('heading',{name:/正在阅读/}).locator('../..');
  const card=shelf.getByRole('button',{name:/超长书名测试/});
  assert.ok(await card.evaluate(node=>node.getBoundingClientRect().width<=node.parentElement.getBoundingClientRect().width+1),'Long titles must stay within their grid tracks');
  assert.ok(await card.locator('.book-cover-stage').evaluate(node=>node.getBoundingClientRect().height<260));
 }
 const authorChart=page.getByRole('heading',{name:'常读作者',exact:true}).locator('..');
 await expect(authorChart.getByRole('listitem')).toHaveCount(5);
 await expect(page.getByRole('button',{name:'展开其余作者'})).toHaveCount(0);
 await page.getByRole('button',{name:/查看全部.*本/}).first().click();
 await page.getByRole('dialog',{name:'在读',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:/7\s*已读/}).click();
 const readList=page.getByRole('dialog',{name:'已读',exact:true});
 const bookRow=id=>readList.getByRole('button',{name:new RegExp('书库年度测试 '+(id+1))});
 const bookDetail=page.getByRole('dialog',{name:'书籍详情'});
 await bookRow(0).click();
 await bookRow(1).click();
 await expect(bookDetail.getByRole('heading',{name:books[1].title,exact:true,level:2})).toBeVisible();
 await page.waitForTimeout(700);
 await expect(bookDetail.getByRole('heading',{name:books[1].title,exact:true,level:2})).toBeVisible();
 assert.deepEqual(detailReads,['book-0','book-1']);
 await page.keyboard.press('Escape');
 await expect(bookRow(1)).toBeFocused();
 failedDetail='book-2';
 await bookRow(2).click();
 const retryBook=readList.getByRole('button',{name:'重试此书'});
 await expect(retryBook).toBeVisible();
 failedDetail='';await retryBook.click();
 await expect(bookDetail.getByRole('heading',{name:books[2].title,exact:true,level:2})).toBeVisible();
 await page.keyboard.press('Escape');
 await bookRow(0).click();
 await page.keyboard.press('Escape');
 await page.waitForTimeout(700);
 await expect(bookDetail).toHaveCount(0);
 await page.getByText('1 本待补完成日期',{exact:true}).waitFor();
 await page.getByRole('heading',{name:'阅读统计',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:fileURLToPath(new URL('insights-desktop.png',output))});await page.getByRole('button',{name:'年度报告',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'年度阅读卡片'});
 console.log('Wait local poster');await dialog.getByRole('img',{name:/本人书库.*预览/}).waitFor();
 const localImg=dialog.getByRole('img');assert.deepEqual(await localImg.evaluate(i=>({width:i.naturalWidth,height:i.naturalHeight})),{width:1080,height:1500});
 const localDownload=page.waitForEvent('download');await dialog.getByRole('link',{name:'下载 PNG'}).click();const download=await localDownload;await download.saveAs(fileURLToPath(new URL('library-2026.png',output)));
 const file=await readFile(new URL('library-2026.png',output));assert.equal(file.subarray(1,4).toString(),'PNG');
 await dialog.getByRole('combobox',{name:/数据来源/}).selectOption('weread');
 assert.equal(await dialog.getByRole('link',{name:'下载 PNG'}).count(),0);
 await dialog.getByLabel('微信读书临时 API Key',{exact:true}).fill('wrk-fixture-key');
 await dialog.getByRole('button',{name:'获取并保存年度数据',exact:true}).click();
 await dialog.getByRole('img',{name:/微信读书.*预览/}).waitFor();assert.equal(await dialog.getByLabel('微信读书临时 API Key',{exact:true}).inputValue(),'');
 const annualRequest=writes.find(x=>x.path==='/api/library/weread/annual');assert.deepEqual(annualRequest.body,{apiKey:'wrk-fixture-key',year:2026,expectedRevision:0});
 assert.equal(await dialog.getByText('26 小时',{exact:true}).count(),1);assert.equal(await dialog.getByText('—',{exact:true}).count(),2,'Unknown read days and hourly values must remain unknown.');
 await page.screenshot({path:fileURLToPath(new URL('annual-desktop.png',output))});
 const remoteDownload=page.waitForEvent('download');await dialog.getByRole('link',{name:'下载 PNG'}).click();await (await remoteDownload).saveAs(fileURLToPath(new URL('weread-2026.png',output)));
 assert.equal(writes.filter(x=>x.path.includes('publications')).length,0);assert.equal(await page.evaluate(()=>Object.values(localStorage).some(x=>x.includes('wrk-fixture-key'))),false);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'年度报告',exact:true}).evaluate(el=>el===document.activeElement),true);
 // A saved snapshot must reopen without credentials; exports must preserve source evidence, never keys.
 await page.getByRole('button',{name:'年度报告',exact:true}).click();await dialog.getByLabel('数据来源').selectOption('weread');
 await dialog.getByText('26 小时',{exact:true}).waitFor();
 assert.equal(await dialog.getByLabel('数据来源').inputValue(),'weread');
 assert.equal(await dialog.getByRole('link',{name:'获取官方 Key'}).getAttribute('href'),'https://weread.qq.com/r/weread-skills');
 const backupEvent=page.waitForEvent('download');await dialog.getByRole('button',{name:'备份 JSON'}).click();const backup=await backupEvent;await backup.saveAs(fileURLToPath(new URL('weread-2026.json',output)));const json=JSON.parse(await readFile(new URL('weread-2026.json',output),'utf8'));
 assert.equal(json.schemaVersion,1);assert.equal(json.units.time,'seconds');assert.equal(json.reports.weread.totalReadSeconds,93600);assert.ok(json.coverage.weread.missingMonths.includes(3));assert.equal(JSON.stringify(json).includes('wrk-fixture-key'),false);
 // Service disabled must not blame the key; a conflict refreshes the authoritative version.
 postError='DISABLED';await dialog.getByLabel('微信读书临时 API Key',{exact:true}).fill('wrk-disabled');await dialog.getByRole('button',{name:'获取并保存年度数据'}).click();await dialog.getByRole('alert').filter({hasText:'尚未启用'}).waitFor();assert.equal(await dialog.getByLabel('微信读书临时 API Key',{exact:true}).inputValue(),'');
 postError='REVISION_CONFLICT';saved={...annual,totalReadSeconds:7200};snapshotRevision=3;await dialog.getByLabel('微信读书临时 API Key',{exact:true}).fill('wrk-conflict');await dialog.getByRole('button',{name:'获取并保存年度数据'}).click();await dialog.getByText('2 小时',{exact:true}).waitFor();await dialog.getByRole('alert').filter({hasText:'其他窗口变更'}).waitFor();
 postError='';await dialog.getByLabel('微信读书临时 API Key',{exact:true}).fill('wrk-correction');await dialog.getByRole('button',{name:'获取并保存年度数据'}).click();await dialog.getByText('1 小时',{exact:true}).waitFor();assert.equal(snapshotRevision,4);
 await dialog.getByLabel('数据来源').selectOption('comparison');await dialog.getByText('2 小时',{exact:true}).waitFor();await dialog.getByText('1 小时',{exact:true}).waitFor();await dialog.getByText(/不计算精确去重或合并总时长/).waitFor();
 await dialog.getByLabel('数据来源').selectOption('local-time');await dialog.getByText('2 小时',{exact:true}).waitFor();
 const yearInput=dialog.getByLabel('年份',{exact:true});await yearInput.fill('');await yearInput.pressSequentially('2024');assert.equal(await yearInput.inputValue(),'2024');await yearInput.press('Enter');await dialog.getByText('2 小时',{exact:true}).waitFor();await yearInput.fill('1999');await yearInput.press('Tab');await dialog.getByRole('alert').filter({hasText:/请输入/}).waitFor();
 await yearInput.fill('2026');await yearInput.press('Enter');await dialog.getByLabel('数据来源').selectOption('weread');await dialog.getByText('1 小时',{exact:true}).waitFor();
 // Late prior-year GET must not replace the current-year saved snapshot or revision.
 delayYear=2024;await yearInput.fill('2024');await yearInput.press('Enter');await yearInput.fill('2026');await yearInput.press('Enter');await dialog.getByText('1 小时',{exact:true}).waitFor();await page.waitForTimeout(900);assert.equal(await yearInput.inputValue(),'2026');assert.equal(await dialog.getByText('1 小时',{exact:true}).count(),1);
 // A request started in WeRead must never inject its result/error into another source.
 delayPost=true;await dialog.getByLabel('微信读书临时 API Key',{exact:true}).fill('wrk-late');await dialog.getByRole('button',{name:'获取并保存年度数据'}).click();await dialog.getByLabel('数据来源').selectOption('local-time');await dialog.getByText('2 小时',{exact:true}).waitFor();await page.waitForTimeout(850);assert.equal(await dialog.getByLabel('数据来源').inputValue(),'local-time');assert.equal(await dialog.getByRole('alert').count(),0);delayPost=false;
 await dialog.getByLabel('数据来源').selectOption('weread');await dialog.getByText('1 小时',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'删除微信快照',exact:true}).click();await dialog.getByRole('button',{name:'取消',exact:true}).click();assert.equal(saved.totalReadSeconds,3600);await dialog.getByRole('button',{name:'删除微信快照',exact:true}).click();await dialog.getByRole('button',{name:'确认删除快照',exact:true}).click();await dialog.getByText(/该年尚无微信年度快照/).waitFor();assert.equal(saved,null);assert.equal(writes.filter(x=>x.path==='/api/library/weread/annual'&&x.body.expectedRevision!==undefined).at(-1).body.expectedRevision,snapshotRevision-1);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'年度报告',exact:true}).evaluate(el=>el===document.activeElement),true);

 await page.setViewportSize({width:390,height:844});console.log('Open annual card');await page.screenshot({path:fileURLToPath(new URL('insights-desktop.png',output))});await page.getByRole('button',{name:'年度报告',exact:true}).click();console.log('Wait local poster');await dialog.getByRole('img',{name:/本人书库.*预览/}).waitFor();assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().width<=innerWidth));await page.screenshot({path:fileURLToPath(new URL('annual-mobile.png',output))});
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await page.setViewportSize({width:768,height:1024});await page.getByRole('button',{name:'年度报告',exact:true}).click();await dialog.evaluate(el=>el.classList.add('reader-night'));await dialog.getByLabel('数据来源').selectOption('local-time');await dialog.getByRole('img',{name:/本站计时.*预览/}).waitFor();assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(32, 38, 32)');for(const control of await dialog.locator('button,input,select,a').all()){if(await control.isVisible())assert.ok(await control.evaluate(el=>el.getBoundingClientRect().height>=44),'Report controls must have 44px touch targets');}await page.screenshot({path:fileURLToPath(new URL('annual-dark-tablet.png',output))});
 assert.deepEqual(errors,[]);console.log('PASS report browser: private direct entry; saved snapshots; revisions/corrections/conflicts/deletion; DISABLED; editable year; stale GET/POST; separate ledger/comparison sources; safe JSON +1080x1500 PNG; cleared keys; no publication; focus; mobile and dark tablet touch targets. '+output.pathname);
 await context.close();
}finally{await browser.close();}
