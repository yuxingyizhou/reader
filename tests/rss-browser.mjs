import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
const base=process.env.LIBRARY_TEST_BASE||'http://localhost:3100';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
let rows=[],blocked=false,calls=0;const feed={url:'https://openai.com/news/rss.xml',title:'OpenAI News',description:'The OpenAI blog',siteUrl:'https://openai.com/news/',fetchedAt:new Date().toISOString(),items:[{id:'1',title:'RSS测试文章',url:'https://openai.com/index/example/',summary:'来自订阅源的摘要。',publishedAt:'2026-12-01T01:00:00Z'}]};
try{
 const p=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/api/**',async route=>{const r=route.request(),path=new URL(r.url()).pathname,data=r.method()==='GET'?null:r.postDataJSON();let value=null;
  if(path==='/api/readyz')value={status:'ready'};
  else if(path==='/api/session')value={user:{id:'rss-user',isAnonymous:false,email:'rss@example.test',role:'user'},expiresAt:'2030-01-01'};
  else if(path==='/api/rpc')value={data:data.method==='bootstrap_profile'?{profile:{id:'rss-user',nickname:'读者'}}:data.method==='my_personal_shelf'?{items:[],total:0,pages:1,page:1,counts:{all:0,want:0,reading:0,read:0}}:null};
  else if(path==='/api/library/rss'){calls++;if(blocked)return route.fulfill({status:502,json:{error:{code:'RSS_UPSTREAM_BLOCKED'}}});value=feed;}
  else if(path==='/api/library/content'){if(r.method()==='POST'){const item={...data,id:'feed-1',revision:1,tags:[]};rows.push(item);value=item;}else value={items:rows,total:rows.length,page:1,pages:1};}
  else if(path==='/api/library/content/feed-1'){if(r.method()==='PATCH'){rows=rows.map(x=>({...x,status:data.status,revision:x.revision+1}));value=rows[0];}else if(r.method()==='DELETE'){rows=[];value={ok:true};}}
  await route.fulfill({json:value});
 });
 await p.goto(base+'/bookshelf?manageTab=newsletters');await expect(p.getByRole('heading',{name:'RSS 订阅'})).toBeVisible();
 await p.getByRole('button',{name:'添加订阅',exact:true}).click();const d=p.getByRole('dialog',{name:'添加 RSS 订阅'});await expect(d.getByLabel('RSS 地址')).toHaveValue(feed.url);
 await d.getByRole('button',{name:'预览订阅',exact:true}).click();await expect(d.getByText(feed.title,{exact:true})).toBeVisible();assert.equal(rows.length,0);
 await d.getByRole('button',{name:'确认订阅',exact:true}).click();await expect(d).not.toBeVisible();await expect(p.getByRole('link',{name:'RSS测试文章 ↗'})).toHaveAttribute('href',feed.items[0].url);assert.equal(rows.length,1);
 await p.reload();await p.getByRole('button',{name:/OpenAI News/}).click();await expect(p.getByText('来自订阅源的摘要。',{exact:true})).toBeVisible();
 blocked=true;await p.getByRole('button',{name:'刷新文章'}).click();await expect(p.getByRole('alert').filter({hasText:'拒绝'})).toContainText('拒绝');assert.equal(rows.length,1);
 const before=calls;await p.getByRole('button',{name:'暂停',exact:true}).click();await expect(p.getByRole('button',{name:'恢复',exact:true})).toBeVisible();await p.getByRole('button',{name:/OpenAI News/}).click();await expect(p.getByRole('button',{name:'刷新文章'})).toBeDisabled();assert.equal(calls,before);
 blocked=false;await p.getByRole('button',{name:'恢复',exact:true}).click();await p.getByRole('button',{name:/OpenAI News/}).click();await expect(p.getByText('来自订阅源的摘要。',{exact:true})).toBeVisible();
 p.once('dialog',dialog=>dialog.accept());await p.getByRole('button',{name:'取消订阅',exact:true}).click();await expect(p.getByText('还没有 RSS 订阅。',{exact:true})).toBeVisible();assert.equal(rows.length,0);assert.deepEqual(errors,[]);
 console.log('PASS: OpenAI preset, preview before saving, subscription persistence, article links/summaries, upstream-error recovery, pause/resume without paused fetch, unsubscribe.');
}finally{await browser.close();}

