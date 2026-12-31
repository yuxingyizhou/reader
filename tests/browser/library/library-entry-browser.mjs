import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const base=process.env.LIBRARY_TEST_BASE||'http://localhost:3100';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined),headless:true});
const cover='/api/book-covers/entries/fixture-book?v=1';
const book={id:'fixture-book',title:'十一时区之旅',author:'测试作者',isbn:'9787513946391',coverUrl:null,localCoverUrl:cover,intro:'旅行的阅读简介。',source:'manual',status:'reading',bookId:null,seconds:0,addedAt:'2026-10-28',details:{rating:5,pages:200,publicationYear:2024,category:'文学',tags:[],revision:1}};
let overviewCalls=0,failCover=false;
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{
  const r=route.request(),path=new URL(r.url()).pathname,body=r.method()==='GET'?null:r.postDataJSON();let data=null;
  if(path.startsWith('/api/book-covers/entries/'))return failCover?route.fulfill({status:404,body:''}):route.fulfill({contentType:'image/gif',body:Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64')});
  if(path==='/api/readyz')data={status:'ready'};
  else if(path==='/api/session')data={user:{id:'fixture-owner',email:'owner@example.test',isAnonymous:false,role:'user'},expiresAt:'2030-01-01'};
  else if(path==='/api/rpc')data={data:body.method==='bootstrap_profile'?{profile:{id:'fixture-owner',nickname:'读者'},soloRoomId:'solo'}:body.method==='my_personal_shelf'?{items:[book],total:1,page:1,pages:1,counts:{all:1,reading:1,want:0,read:0}}:null};
  else if(path==='/api/library/overview'){overviewCalls++;data={books:[book],counts:{books:1,reading:1,want:0,read:0},revision:1};}
  else if(path==='/api/library/profile')data={displayTitle:'旧名称',bio:'',links:[],revision:1};
  else if(path==='/api/library/export')data={books:[book],content:[]};
  else if(path==='/api/library/capabilities')data={semanticSearch:{enabled:false}};
  else if(path==='/api/library/publications')data=null;
  else if(path==='/api/reader/recent')data={items:[],nextCursor:null};
  await route.fulfill({json:data});
 });
 await page.goto(base+'/bookshelf');
 await expect(page.getByRole('button',{name:'查看 十一时区之旅',exact:true})).toBeVisible();
 assert.equal(await page.locator('.book-rating').count(),0,'private cover view must not render ratings');
 assert.equal(overviewCalls,0,'private shelf must not fetch rating overview');
 await page.getByRole('button',{name:'列表视图',exact:true}).click();
 await expect(page.locator('.library-list-entry')).toBeVisible();
 assert.equal(await page.locator('.book-rating').count(),0,'private list must not render ratings');
 await expect(page.getByRole('link',{name:/公开书库/})).toHaveAttribute('href','/shelf-public?preview=owner');
 await page.getByRole('button',{name:'书库更多操作'}).click();
 await page.getByRole('menuitem',{name:'书库展示',exact:true}).click();
 await expect(page.getByRole('heading',{name:'书库展示',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'从结果中随机',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:book.title,exact:true}),image=dialog.getByRole('img',{name:book.title+'封面',exact:true});
 await expect(image).toBeVisible();
 await expect.poll(()=>image.evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);
 await expect(dialog.getByText(book.intro,{exact:true})).toBeVisible();
 await mkdir('artifacts/library-entry',{recursive:true});
 await page.screenshot({path:'artifacts/library-entry/random-cover.png'});
 await page.keyboard.press('Escape');
 await expect(dialog).not.toBeVisible();
 await expect(page.getByRole('button',{name:'从结果中随机',exact:true})).toBeFocused();
 failCover=true;await page.reload();
 await page.getByRole('button',{name:'从结果中随机',exact:true}).click();
 await expect(dialog.locator('[data-cover-fallback]')).toBeVisible();
 assert.deepEqual(errors,[]);
 console.log('PASS: no private ratings or rating fetch, list/cover views, public-library entry/title, random cover loaded, intro, keyboard close/focus restore, failed-cover fallback.');
}finally{await browser.close();}

