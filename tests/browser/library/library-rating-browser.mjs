import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const details={rating:null,pages:120,publicationYear:2024,completedDate:null,startedDate:null,category:'文学',tags:['原标签'],revision:0,updatedAt:null};
const book={id:'rating-book',title:'评分测试书',author:'测试作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null,bookId:null,status:'want',addedAt:'2026-10-28',lastReadAt:null,seconds:0,amberCreatedAt:null,source:'manual'};
try{const page=await browser.newPage({viewport:{width:1440,height:1000}}),writes=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{const r=route.request(),path=new URL(r.url()).pathname;let data;
 if(path==='/api/session')data={user:{id:'rating-owner',email:'fixture@example.test',emailVerified:true,isAnonymous:false,role:'user'},expiresAt:'2030-01-01'};
 else if(path==='/api/readyz')data={status:'ready'};
 else if(path==='/api/rpc'){const {method}=r.postDataJSON();data={data:method==='bootstrap_profile'?{profile:{id:'rating-owner',nickname:'测试',avatar:'leaf',totalSeconds:0},soloRoomId:'solo'}:method==='my_personal_shelf'?{items:[book],total:1,page:1,pages:1,pageSize:24,counts:{all:1,want:1,read:0,reading:0}}:method==='get_personal_shelf_entry'?book:null};}
 else if(path==='/api/library/overview')data={books:[{...book,details:{...details}}],counts:{books:1,want:1,read:0,reading:0,articles:0,newsletters:0},stats:{},revision:details.revision};
 else if(path==='/api/library/entries/rating-book/details'){if(r.method()==='PATCH'){const patch=r.postDataJSON();writes.push(patch);assert.equal(patch.expectedRevision,details.revision);assert.ok(!('revision'in patch));assert.ok(!('updatedAt'in patch));const {expectedRevision,...rest}=patch;Object.assign(details,rest,{revision:details.revision+1,updatedAt:Date.now()});}data={...details};}
 else if(path==='/api/bookshelf/config')data={registrationEnabled:true,mailEnabled:false,wereadImportEnabled:true};
 else return route.fulfill({status:404,json:{error:{code:'FIXTURE_NOT_FOUND'}}});return route.fulfill({json:data});
 });
 await page.goto((process.env.REPORT_TEST_BASE||'http://localhost:3100')+'/bookshelf');
 await page.getByRole('button',{name:'给《评分测试书》评 5 星',exact:true}).click();await expect(page.getByRole('button',{name:'给《评分测试书》评 5 星',exact:true})).toHaveAttribute('aria-pressed','true');assert.equal(details.rating,5);
 await page.getByRole('button',{name:'清除《评分测试书》评分',exact:true}).click();await expect(page.getByRole('button',{name:'清除《评分测试书》评分',exact:true})).toHaveCount(0);assert.equal(details.rating,null);
 await page.getByRole('button',{name:'列表视图'}).click();await page.getByRole('button',{name:'给《评分测试书》评 2 星',exact:true}).click();await expect(page.getByRole('button',{name:'给《评分测试书》评 2 星',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:/评分测试书 测试作者/}).click();const dialog=page.getByRole('dialog',{name:'书籍详情'});await expect(dialog.getByRole('button',{name:'给《评分测试书》评 2 星'})).toHaveAttribute('aria-pressed','true');
 await dialog.getByText('分类与阅读日期',{exact:true}).click();await dialog.getByLabel('版本页数').fill('333');await dialog.getByRole('button',{name:'给《评分测试书》评 4 星'}).click();await expect(dialog.getByRole('button',{name:'给《评分测试书》评 4 星'})).toHaveAttribute('aria-pressed','true');await expect(dialog.getByLabel('版本页数')).toHaveValue('333');
 await dialog.getByRole('button',{name:'保存阅读资料'}).click();await expect(dialog.getByText('已保存',{exact:true})).toBeVisible();assert.equal(details.pages,333);assert.equal(details.rating,4);assert.deepEqual(details.tags,['原标签']);assert.equal(writes.length,5);assert.equal(writes[0].rating,5);assert.deepEqual(Object.keys(writes[0]).sort(),['expectedRevision','rating']);assert.ok(!('rating'in writes.at(-1)));assert.deepEqual(errors,[]);
 await mkdir('artifacts/library-rating',{recursive:true});await page.screenshot({path:'artifacts/library-rating/detail.png'});console.log('PASS rating browser: grid/list/detail, save/change/clear, strict payload and preserved unsaved metadata.');
}finally{await browser.close();}
