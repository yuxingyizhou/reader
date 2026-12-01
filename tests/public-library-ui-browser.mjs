import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const base=process.env.LIBRARY_TEST_BASE||'http://localhost:3100';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined),headless:true});
const details={rating:5,pages:200,publicationYear:2024,completedDate:'2026-09-12',startedDate:'2026-08-01',category:'文学',tags:['中文'],revision:1,updatedAt:null};
const books=[{id:'fixture-book',title:'中文夜读',author:'测试作者',isbn:'9780000000000',coverUrl:null,intro:'一本关于夜晚的书。',sourceUrl:'https://private.example.test',bookId:null,status:'read',addedAt:'2026-10-28',lastReadAt:'2026-10-28',seconds:88000,amberCreatedAt:'2026-10-28',source:'weread',details}];
const safe={title:books[0].title,author:books[0].author,intro:books[0].intro,isbn:books[0].isbn,rating:5,pages:200,publicationYear:2024,category:'文学',tags:['中文']};
let publication=null,jev={configured:false,enabled:false,publicEnabled:false,model:'jev-latest',dailyLimit:30,usedToday:0,encryptionReady:true,revision:0};
const publicData={version:1,publicationRevision:1,recommendationEnabled:true,profile:{displayTitle:'测试公开书库',bio:'',links:[]},books:[safe],content:[{kind:'article',title:'公开文章示例',author:'作者',tags:[]}]};
const writes=[],errors=[];
try {
 await mkdir('artifacts/public-library-ui',{recursive:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{const r=route.request(),path=new URL(r.url()).pathname,body=r.method()==='GET'?null:r.postDataJSON();let data;
 if(r.method()!=='GET')writes.push({path,body});
 if(path==='/api/readyz')data={status:'ready'};
 else if(path==='/api/session')data={user:{id:'ui-owner',email:'fixture@example.test',emailVerified:true,isAnonymous:false,role:'user'},expiresAt:'2030-01-01'};
 else if(path==='/api/rpc'){const {method}=body;data={data:method==='bootstrap_profile'?{profile:{id:'ui-owner',nickname:'测试读者',avatar:'leaf',totalSeconds:0},soloRoomId:'solo'}:method==='my_personal_shelf'?{items:books,total:1,page:1,pages:1,pageSize:24,counts:{all:1,read:1,reading:0,want:0}}:null};}
 else if(path==='/api/library/overview')data={books,counts:{books:1,read:1,reading:0,want:0,articles:0,newsletters:0},stats:{},revision:1};
 else if(path==='/api/library/profile')data={displayTitle:'测试公开书库',bio:'',links:[],revision:1};
 else if(path==='/api/library/export')data={version:1,books,content:[],profile:{displayTitle:'测试公开书库',bio:'',links:[],revision:1}};
 else if(path==='/api/library/capabilities')data={semanticSearch:{enabled:jev.enabled,mode:jev.enabled?'live':'unconfigured'}};
 else if(path==='/api/library/publications/preview')data=publicData;
 else if(path==='/api/library/publications'){if(r.method()==='POST')publication={slug:'10000000-0000-4000-8000-000000000001',enabled:true,revision:1,selection:body,snapshot:publicData,publishedAt:1};if(r.method()==='PATCH')publication={...publication,enabled:body.enabled,revision:publication.revision+1};data=publication;}
 else if(path==='/api/library/jev'){if(r.method()==='PATCH')jev={...jev,...body,configured:true,revision:jev.revision+1};if(r.method()==='DELETE')jev={...jev,configured:false,enabled:false,publicEnabled:false,revision:jev.revision+1};const {apiKey,expectedRevision,...safeSettings}=jev;data=safeSettings;}
 else if(path==='/api/library/search')data={mode:'live',results:[{entryId:'fixture-book',score:1}]};
 else if(path.startsWith('/api/public/library/')){if(body?.query==='slow')await new Promise(resolve=>setTimeout(resolve,800));if(body?.query==='failure')return route.fulfill({status:429,json:{error:{code:'RATE_LIMITED'}}});data=path.endsWith('/recommend')?{mode:'live',results:[{index:0,score:1}],publicationRevision:body?.query==='stale'?2:1}:publicData;}
 else if(path==='/api/bookshelf/config')data={registrationEnabled:true,mailEnabled:false,wereadImportEnabled:true};
 else return route.fulfill({status:404,json:{error:{code:'FIXTURE_NOT_FOUND'}}});
 await route.fulfill({json:data});});
 await page.goto(base+'/bookshelf?experience=showcase');
 await expect(page.getByRole('heading',{name:'中文夜读',exact:true})).toBeVisible();
 const ownerBody=await page.locator('body').innerText();for(const text of ['已读','琥珀','2026-09-12','88000','开始共读','继续阅读'])assert.ok(!ownerBody.includes(text),`private content: ${text}`);
 await page.screenshot({path:'artifacts/public-library-ui/owner-desktop.png',fullPage:true});await page.getByRole('button',{name:/外观/}).click();await page.getByRole('menuitem',{name:'夜间'}).click();await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/public-library-ui/owner-dark-mobile.png',fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.getByRole('button',{name:/外观/}).click();await page.getByRole('menuitem',{name:'白天'}).click();await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:/中文夜读.*测试作者/}).click();await expect(page.getByRole('dialog',{name:'中文夜读'})).toBeVisible();assert.ok(!(await page.getByRole('dialog').innerText()).includes('2026-09-12'));await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'分享管理',exact:true}).click();const share=page.getByRole('dialog',{name:'分享书库'});await expect(share.getByText('我的评分',{exact:true})).toBeVisible();assert.equal(await share.getByText('阅读状态',{exact:true}).count(),0);await share.getByRole('button',{name:'全选书籍',exact:true}).click();await share.getByRole('button',{name:'预览将公开的内容'}).click();await share.getByLabel('我确认公开以上元数据').check();await share.getByRole('button',{name:'确认发布',exact:true}).click();await expect(share.getByRole('heading',{name:'公开链接'})).toBeVisible();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'分享管理',exact:true}).click();await share.getByRole('button',{name:'撤回分享'}).click();
 await expect(share.getByText('分享状态：已撤回')).toBeVisible();assert.deepEqual(writes.find(x=>x.path==='/api/library/publications'&&x.body.enabled===false).body,{enabled:false,expectedRevision:1,confirmed:false});
 await share.getByRole('button',{name:'开启上次发布的书库'}).click();await expect(share.getByText('分享状态：已发布')).toBeVisible();
 await share.getByRole('button',{name:'撤回分享'}).click();await expect(share.getByText('分享状态：已撤回')).toBeVisible();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'书库设置'}).click();await page.getByRole('menuitem',{name:'Jev 设置',exact:true}).click();const config=page.getByRole('dialog',{name:'Jev 推荐设置'});await config.getByLabel('API 密钥',{exact:true}).fill('fixture-secret');await config.getByLabel('启用我的 Jev 推荐').check();await config.getByLabel('允许访客在公开书库使用推荐').check();await config.getByRole('button',{name:'保存设置'}).click();await expect(config.getByText('设置已保存。')).toBeVisible();assert.equal(await config.locator('input[type=password]').inputValue(),'');assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('fixture-secret'));await page.keyboard.press('Escape');
 await page.getByText('向书库提问',{exact:true}).click();await page.getByLabel('向书库提问').fill('安静夜晚');await page.getByRole('button',{name:'Jev 推荐',exact:true}).click();await expect(page.getByText('推荐结果',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'书库设置'}).click();await page.getByRole('menuitem',{name:'Jev 设置',exact:true}).click();await config.getByRole('button',{name:'删除密钥',exact:true}).click();await expect(config.getByText('删除密钥将立即关闭本人及访客推荐。确认删除？')).toBeVisible();await config.getByRole('button',{name:'确认删除密钥'}).click();await expect(config.getByText('密钥已删除，推荐已关闭。')).toBeVisible();await page.keyboard.press('Escape');
 await page.goto(base+'/shelf-public?slug=10000000-0000-4000-8000-000000000001');await expect(page.getByRole('heading',{name:'中文夜读',exact:true})).toBeVisible();await page.getByText('向书库提问',{exact:true}).click();await page.getByLabel('向 Jev 寻书').fill('中文');await page.getByRole('button',{name:'Jev 推荐',exact:true}).click();await expect(page.getByText('推荐结果',{exact:true})).toBeVisible();for(const text of ['琥珀','已读','2026-09-12','管理视图','Jev 设置'])assert.ok(!(await page.locator('body').innerText()).includes(text));
 await page.getByLabel('向 Jev 寻书').fill('slow');await page.getByRole('button',{name:'Jev 推荐',exact:true}).click();await page.getByRole('button',{name:'取消',exact:true}).click();await page.waitForTimeout(900);assert.equal(await page.getByText('推荐结果',{exact:true}).count(),0);
 await page.getByLabel('向 Jev 寻书').fill('stale');await page.getByRole('button',{name:'Jev 推荐',exact:true}).click();await expect(page.getByText('书库已经更新，请重新载入后推荐。',{exact:false})).toBeVisible();
 await page.getByLabel('向 Jev 寻书').fill('failure');await page.getByRole('button',{name:'Jev 推荐',exact:true}).click();await expect(page.getByText('推荐暂不可用，可能已关闭或今日额度已用完。仍可使用书籍搜索。',{exact:false})).toBeVisible();
 await page.getByLabel('向 Jev 寻书').fill('中文');await page.getByRole('button',{name:'Jev 推荐',exact:true}).click();await expect(page.getByText('推荐结果',{exact:true})).toBeVisible();
 await page.getByLabel('搜索书籍').fill('中文夜读');
 await page.getByRole('button',{name:'文章',exact:true}).click();
 await expect(page.getByRole('heading',{name:'公开文章示例'})).toBeVisible();
 await page.goBack();
 await expect(page.getByLabel('搜索书籍')).toHaveValue('中文夜读');
 await page.getByRole('button',{name:'从结果中随机'}).click();
 await expect(page.getByRole('dialog',{name:'中文夜读'})).toBeVisible();
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});await mkdir('artifacts/public-library-ui',{recursive:true});await page.screenshot({path:'artifacts/public-library-ui/public-mobile.png',fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 console.log('PASS: safe owner/public cards and details, no private records, share preview/confirm/off, Jev key clearing/opt-in/deletion, actual mocked recommendations, cancel/stale/error handling, mobile width.');
} finally {await browser.close();}
