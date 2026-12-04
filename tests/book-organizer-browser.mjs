import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

const base=process.env.LIBRARY_TEST_BASE||'http://localhost:3100';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Use a local Reader instance');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true});
try{
 for(const [width,colorScheme] of [[1440,'light'],[390,'dark']]){
  const page=await browser.newPage({viewport:{width,height:900},colorScheme});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const book={id:'00000000-0000-4000-8000-000000000012',title:'城的历史',author:'作者',isbn:'9780306406157',
   intro:null,status:'want',source:'manual',addedAt:1,seconds:0};
  const empty={items:[],total:0,page:1,pages:1};
  const counts={all:1,want:1,reading:0,read:0};
  const terms=[{id:'history',kind:'topic',label:'历史',definition:'以历史为主'}];
  const applied=[];
  let missing='';
  await page.route('**/api/**',async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const data=request.method()==='GET'?null:request.postDataJSON();
   let value={};
   if(path==='/api/session')value={user:{id:'book-owner',isAnonymous:false,email:'reader@example.test',role:'user'},expiresAt:'2030-01-01'};
   else if(path==='/api/readyz')value={status:'ready'};
   else if(path==='/api/rpc'){
    if(data.method==='my_personal_shelf')missing=data.args.p_missing||'';
    const shelf={...empty,items:missing==='intro'&&book.intro?[]:[book],total:1,pageSize:24,counts};
    value={data:({bootstrap_profile:{profile:{id:'book-owner',nickname:'读者'},soloRoomId:'solo'},
     my_personal_shelf:shelf,get_personal_shelf_entry:book})[data.method]??empty};
   }else if(path==='/api/reader/recent'||path==='/api/reader/uploads')value=empty;
   else if(path.endsWith('/details'))value={revision:0,category:null,pages:null,tags:[],rating:null,startedDate:null,completedDate:null};
   else if(path.endsWith('/organizer/settings'))value={provider:'deepseek',baseUrl:'https://api.deepseek.com',model:'test-model',configured:true,terms,revision:1};
   else if(path.endsWith('/organizer/generate')){
    assert.equal(data.entryId,book.id);
    value={token:'fake-proposal',current:{intro:book.intro,tags:[]},intro:book.intro?null:'版本书目摘录',tags:terms,
     evidence:{url:'https://openlibrary.org/books/OL123M',excerpt:'版本书目摘录',match:'isbn'}};
   }else if(path.endsWith('/organizer/apply')){
    applied.push(data);
    if(data.intro)book.intro='版本书目摘录';
    value={intro:data.intro?'saved':'skipped',tags:data.tags?'saved':'skipped'};
   }
   await route.fulfill({json:value});
  });
  await page.goto(base+'/bookshelf');
  await page.getByRole('button',{name:'查看 城的历史',exact:true}).click();
  const detail=page.getByRole('dialog',{name:'书籍详情',exact:true});
  const more=detail.getByRole('button',{name:'书籍更多操作'});
  await more.focus();await page.keyboard.press('ArrowDown');
  await expect(detail.getByRole('menuitem',{name:'编辑资料'})).toBeFocused();
  await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
  const organizer=page.getByRole('dialog',{name:'整理资料',exact:true});
  await organizer.getByRole('button',{name:'生成建议'}).click();
  await expect(organizer.getByText('建议　版本书目摘录',{exact:true})).toBeVisible();
  await expect(organizer.getByRole('button',{name:'采纳所选字段'})).toBeDisabled();
  await organizer.getByText('查看来源',{exact:true}).click();
  await expect(organizer.getByRole('link',{name:/Open Library/})).toHaveAttribute('href','https://openlibrary.org/books/OL123M');
  await organizer.getByRole('checkbox',{name:'采纳简介'}).check();
  await organizer.getByRole('button',{name:'采纳所选字段'}).click();
  await expect(organizer.getByText('已采纳简介。')).toBeVisible();
  assert.deepEqual(applied,[{token:'fake-proposal',intro:true,tags:false}]);
  assert(await organizer.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await organizer.getByRole('button',{name:'完成',exact:true}).click();
  await expect(more).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'书库更多操作'}).click();
  await page.getByRole('menuitem',{name:'批量管理'}).click();
  await page.getByLabel('资料筛选').selectOption('tags');
  await expect.poll(()=>missing).toBe('tags');
  await page.getByRole('checkbox',{name:'全选当前页'}).check();
  await page.getByRole('button',{name:'整理资料',exact:true}).click();
  await expect(organizer).toBeVisible();
  await organizer.getByRole('button',{name:'生成建议'}).click();
  await expect(organizer.getByRole('checkbox',{name:'采纳标签'})).toBeVisible();
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS: private bookshelf organizer keyboard, field adoption, bulk filtering, desktop and mobile.');
}finally{await browser.close();}
