import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const base=process.env.LIBRARY_TEST_BASE||'http://127.0.0.1:3100';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const book={id:'layout-one',title:'布局测试书',author:'测试作者',isbn:null,coverUrl:'/broken-cover.jpg',intro:null,sourceUrl:null,bookId:null,status:'read',addedAt:'2026-01-01',lastReadAt:null,seconds:0,externalSeconds:0,amberCreatedAt:null,source:'manual',details:{rating:4,pages:100,publicationYear:2024,completedDate:'2026-02-02',startedDate:null,category:'文学',tags:[],revision:1,updatedAt:null}};
let auxiliaryFailure=false;
try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/broken-cover.jpg',r=>r.fulfill({status:404,body:''}));
 await page.route('**/api/**',async route=>{
  const r=route.request(),p=new URL(r.url()).pathname;let data;
  if(p==='/api/readyz')data={status:'ready'};
  else if(p==='/api/session')data={user:{id:'layout-owner',isAnonymous:false,email:'layout@example.test',emailVerified:true,role:'user'},expiresAt:'2030-01-01'};
  else if(p==='/api/rpc'){const {method}=r.postDataJSON();data={data:method==='bootstrap_profile'?{profile:{id:'layout-owner',nickname:'布局测试',avatar:'leaf',totalSeconds:0},soloRoomId:'solo'}:method==='my_personal_shelf'?{items:[book],total:1,page:1,pages:1,pageSize:24,counts:{all:1,read:1,reading:0,want:0}}:null};}
  else if(p==='/api/library/overview')data={books:[book],counts:{books:1,read:1,reading:0,want:0,articles:0,newsletters:0},revision:1,stats:{}};
  else if(auxiliaryFailure&&['/api/library/profile','/api/library/publications','/api/library/export','/api/library/capabilities'].includes(p))return route.fulfill({status:503,json:{error:{code:'UNAVAILABLE'}}});
  else if(p==='/api/library/profile')data={displayTitle:'布局测试书库',bio:'',links:[],revision:1};
  else if(p==='/api/library/export')data={version:1,books:[book],content:[]};
  else if(p==='/api/library/publications')data=null;
  else if(p==='/api/library/capabilities')data={semanticSearch:{enabled:false,mode:'unconfigured'}};
  else if(p==='/api/bookshelf/config')data={wereadImportEnabled:true};
  else return route.fulfill({status:404,json:{error:{code:'NOT_FOUND'}}});
  return route.fulfill({json:data});
 });
 await mkdir('artifacts/library-layout',{recursive:true});
 for(const [width,height]of [[1440,1000],[1024,768],[768,1024]]){
  await page.setViewportSize({width,height});await page.goto(base+'/bookshelf?experience=showcase');
  const search=page.getByRole('textbox',{name:'搜索书籍',exact:true});await expect(search).toBeVisible();
  const rect=await search.boundingBox();assert.ok(rect&&rect.y+rect.height<height,`search outside first screen: ${width}x${height}, y=${rect?.y}`);
  assert.equal(await page.getByRole('region',{name:'浏览书脊'}).count(),1);
  assert.equal(await page.getByRole('region',{name:'浏览书脊'}).getByRole('button').count(),1,'one real book gets one spine');
  await search.fill('不存在');await expect(page.getByText('没有符合条件的书籍。',{exact:true})).toBeVisible();await search.fill('布局');
  await expect(page.getByRole('heading',{name:book.title,exact:true})).toBeVisible();
  const cover=page.getByRole('button',{name:/布局测试书.*测试作者/}).locator('[data-cover-fallback]');await expect(cover).toBeVisible();assert.ok((await cover.boundingBox()).height>100);
  await page.screenshot({path:`artifacts/library-layout/owner-${width}x${height}.png`,fullPage:true});
 }
 auxiliaryFailure=true;await page.reload();await expect(page.getByRole('heading',{name:book.title,exact:true})).toBeVisible();
 await page.getByRole('textbox',{name:'搜索书籍',exact:true}).fill('布局');await expect(page.getByRole('heading',{name:book.title,exact:true})).toBeVisible();
 auxiliaryFailure=false;await page.goto(base+'/bookshelf?experience=manage&manageTab=insights');
 await page.getByRole('button',{name:/^1\s*已读$/}).click();await expect(page.getByRole('heading',{name:'我的书架',exact:true})).toBeVisible();
 assert.equal(new URL(page.url()).searchParams.get('manageTab'),'books');
 await expect(page.getByRole('group',{name:'阅读状态筛选'}).getByRole('button',{name:/已读/})).toHaveAttribute('aria-pressed','true');
 assert.deepEqual(errors,[]);console.log('PASS layout: first-screen search, actual spine count, cover fallback, optional service isolation, statistics navigation, PC/tablet dimensions.');
}finally{await browser.close();}
