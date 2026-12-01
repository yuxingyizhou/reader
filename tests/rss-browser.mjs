import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const base=process.env.LIBRARY_TEST_BASE||'http://localhost:3100';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const sourceId='00000000-0000-4000-8000-000000000001',bookId='00000000-0000-4000-8000-000000000002';
const article={id:'rss-article-1',title:'RSS测试文章',url:'https://openai.com/index/example/',summary:'来自订阅源的摘要。',imageUrl:'https://openai.com/test-article.png',content:{format:'html',value:'<p>来自订阅源的正文。</p><ol><li><a href="#topic">目录章节</a></li></ol><h3 id="topic">保留正文标题</h3><p>这里是安全正文。</p><iframe src="https://openai.com/test-frame.html"></iframe><img src="javascript:alert(1)" onerror="window.bad=true"><script>window.bad=true</script>'},publishedAt:'2026-12-01T01:00:00Z'};
article.content.value+='<p>这一段用于验证长文章滚动时仍能前往原站。</p>'.repeat(24);
const feed={url:'https://openai.com/news/rss.xml',title:'OpenAI News',iconUrl:'https://openai.com/test-avatar.png',description:'The OpenAI blog',siteUrl:'https://openai.com/news/',fetchedAt:new Date().toISOString(),items:[article]};
const empty={items:[],total:0,pages:1,page:1};
let rows=[],blocked=false,calls=0,mark=null,openedAt=null,savedAt=null;
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const saved=()=>({sourceId,sourceTitle:rows[0]?.title||feed.title,article,mark,openedAt,savedAt});
 await page.route('https://openai.com/test-*.png',route=>route.fulfill({contentType:'image/gif',body:Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64')}));
 await page.route('**/api/**',async route=>{
  const r=route.request(),url=new URL(r.url()),path=url.pathname,data=r.method()==='GET'?null:r.postDataJSON();
  let value=null;
  if(path==='/api/readyz')value={status:'ready'};
  else if(path==='/api/session')value={user:{id:'rss-user',isAnonymous:false,email:'rss@example.test',role:'user'},expiresAt:'2030-01-01'};
  else if(path==='/api/rpc'){
   const values={bootstrap_profile:{profile:{id:'rss-user',nickname:'读者'},soloRoomId:'solo'},my_personal_shelf:{...empty,counts:{all:0,want:0,reading:0,read:0}},my_reading_history_page:{...empty,total:1,items:[{id:'past-reading',book:{id:bookId,title:'过去读过的书',author:'作者'},startedAt:Date.now(),seconds:630,note:'这一页有收获。'}]}};
   value={data:values[data.method]||null};
  }
  else if(path==='/api/reader/recent')value={items:[{scope:{bookId,hash:'a'.repeat(64)},title:'继续读这本书',author:'作者',position:{progress:.2,sectionLabel:'第二章'},updatedAt:Date.now()}],nextCursor:null};
  else if(path==='/api/library/rss'){calls++;if(blocked)return route.fulfill({status:502,json:{error:{code:'RSS_UPSTREAM_BLOCKED'}}});value=feed;}
  else if(path==='/api/library/rss/saved')value={items:mark&&(url.searchParams.get('mode')==='recent'?openedAt:mark.starred)?[saved()]:[],more:false};
  else if(path==='/api/library/rss/sources/'+sourceId){
   if(r.method()==='POST')value={items:mark?[mark]:[]};
   else if(r.method()==='GET')value=saved();
   else {
    mark ||= {id:article.id,readAt:null,starred:false};
    if(data.opened){openedAt=Date.now();mark.readAt=openedAt;}
    if(typeof data.read==='boolean')mark.readAt=data.read?Date.now():null;
    if(typeof data.starred==='boolean'){if(data.starred&&!mark.starred)savedAt=Date.now();mark.starred=data.starred;}
    value=mark;
   }
  }
  else if(path==='/api/library/content'){
   if(r.method()==='POST'){const item={...data,id:sourceId,revision:1,tags:[]};rows.push(item);value=item;}
   else value={...empty,items:rows,total:rows.length};
  }
  else if(path==='/api/library/content/'+sourceId){
   if(r.method()==='PATCH'){rows=rows.map(row=>({...row,...data,revision:row.revision+1}));value=rows[0];}
   else if(r.method()==='DELETE'){rows=[];mark=null;openedAt=null;value={ok:true};}
  }
  await route.fulfill({json:value});
 });
 await page.goto(base+'/bookshelf?manageTab=newsletters');
 await expect(page.getByRole('heading',{name:'RSS 订阅',exact:true})).toBeVisible();
 const add=page.getByRole('dialog',{name:'添加 RSS 订阅'});
 await page.getByRole('button',{name:'添加订阅',exact:true}).click();
 await expect(add.getByLabel('RSS 地址')).toHaveValue(feed.url);
 await add.getByLabel('分组',{exact:true}).fill('AI 与工程');
 await add.getByRole('button',{name:'预览订阅',exact:true}).click();
 await expect(add.getByText(feed.title,{exact:true})).toBeVisible();
 await expect(add.getByLabel('订阅名称')).toHaveValue(feed.title);
 await add.getByLabel('订阅名称').fill('我的 OpenAI');
 assert.equal(rows.length,0);
 await add.getByRole('button',{name:'确认订阅',exact:true}).click();
 await expect(add).not.toBeVisible();
 await expect(page.getByText('AI 与工程',{exact:true})).toBeVisible();
 const pane=page.getByRole('region',{name:'订阅文章',exact:true});
 const reader=page.getByRole('region',{name:'文章预览',exact:true});
 const row=()=>pane.getByRole('button',{name:/RSS测试文章/});
 await row().click();
 const original=reader.getByRole('link',{name:'前往原站',exact:true});
 await expect(original).toHaveAttribute('href',article.url);
 await page.setViewportSize({width:1920,height:1080});
 const workspace=await pane.locator('..').boundingBox();
 const readerBox=await reader.boundingBox();
 assert.ok(workspace.width>=1920*.9,'RSS should use most of the desktop window');
 assert.ok(readerBox.width>(await pane.boundingBox()).width,'RSS should give the reader the widest column');
 assert.ok(await reader.evaluate(element=>{element.scrollTop=450;return element.scrollTop>=400;}));
 const originalBox=await original.boundingBox();
 assert.ok(originalBox.y>=readerBox.y&&originalBox.y+originalBox.height<=readerBox.y+readerBox.height);
 await page.context().route(article.url,route=>route.fulfill({body:'Original article'}));
 const [originalTab]=await Promise.all([page.waitForEvent('popup'),original.click()]);
 await originalTab.waitForURL(article.url);
 await originalTab.close();
 await reader.evaluate(element=>{element.scrollTop=0;});
 await expect(reader.getByRole('heading',{name:'保留正文标题'})).toBeVisible();
 await expect(reader.getByRole('link',{name:'目录章节'})).toHaveAttribute('href',/#rss-article-anchor-/);
 await expect(reader.locator('iframe,script,[onerror]')).toHaveCount(0);
 assert.equal(await page.evaluate(()=>Boolean(window.bad)),false);
 await expect(page.locator('img[src="https://openai.com/test-avatar.png"]')).toBeVisible();
 await expect(pane.locator('img[src="https://openai.com/test-article.png"]')).toBeVisible();
 await reader.getByRole('button',{name:'收藏文章',exact:true}).click();
 await expect(reader.getByRole('button',{name:'取消收藏',exact:true})).toBeVisible();
 await mkdir('artifacts/rss-workspace',{recursive:true});
 await page.screenshot({path:'artifacts/rss-workspace/desktop.png'});
 await page.getByRole('link',{name:'管理收藏文章'}).click();
 const timeline=page.getByRole('region',{name:'RSS 收藏时间列表'});
 await expect(timeline.getByRole('link',{name:article.title,exact:true})).toBeVisible();
 await timeline.getByRole('link',{name:article.title,exact:true}).click();
 await expect(reader.getByRole('heading',{name:article.title,exact:true})).toBeVisible();
 await page.getByRole('button',{name:'未读',exact:true}).click();
 await expect(row()).toHaveCount(0);
 await page.getByRole('button',{name:'收藏',exact:true}).click();
 await row().click();
 await reader.getByRole('button',{name:'标为未读',exact:true}).click();
 await expect(reader.getByRole('button',{name:'标为已读',exact:true})).toBeVisible();
 await page.getByRole('navigation',{name:'主导航'}).getByRole('link',{name:'阅读',exact:true}).click();
 await expect(page.getByRole('heading',{name:'继续阅读',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'阅读记录',exact:true}).click();
 await expect(page.getByRole('heading',{name:'过去阅读记录',exact:true})).toBeVisible();
 await expect(page.getByText('过去读过的书',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'订阅文章',exact:true}).click();
 await page.getByRole('link',{name:article.title,exact:true}).click();
 await expect(reader.getByRole('heading',{name:article.title,exact:true})).toBeVisible();
 await page.setViewportSize({width:768,height:900});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.setViewportSize({width:390,height:844});
 await expect(reader.getByRole('button',{name:/返回文章列表/})).toBeVisible();
 await expect(original).toBeVisible();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await reader.getByRole('button',{name:/返回文章列表/}).click();
 await page.setViewportSize({width:1440,height:1000});

 const manager=page.getByRole('dialog',{name:'订阅源管理'});
 const manage=()=>page.getByRole('button',{name:'订阅源管理',exact:true}).click();
 await manage();await manager.getByRole('button',{name:'编辑名称和分组'}).click();
 await expect(manager.getByLabel('订阅名称')).toHaveValue('我的 OpenAI');
 await manager.getByLabel('订阅名称').fill('OpenAI 新闻');
 await manager.getByLabel('分组',{exact:true}).fill('新闻');await manager.getByRole('button',{name:'保存订阅源'}).click();
 await expect(manager.getByText('新闻 · 订阅中')).toBeVisible();
 await manager.getByRole('button',{name:'暂停',exact:true}).click();await expect(manager.getByRole('button',{name:'恢复',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');const before=calls;
 await page.getByRole('button',{name:/OpenAI 新闻.*已暂停/}).click();
 await expect(page.getByRole('button',{name:'刷新文章'})).toBeDisabled();assert.equal(calls,before);
 blocked=true;await manage();await manager.getByRole('button',{name:'恢复',exact:true}).click();
 await expect(manager.getByRole('button',{name:'暂停',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'刷新文章'}).click();
 await expect(pane.getByRole('alert')).toContainText('拒绝');assert.equal(rows.length,1);
 await page.getByRole('link',{name:'管理收藏文章'}).click();
 await timeline.getByRole('button',{name:'取消收藏',exact:true}).click();
 await expect(timeline.getByText('还没有 RSS 收藏。',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'订阅管理',exact:true}).click();
 await page.getByRole('button',{name:'收藏',exact:true}).click();
 await expect(pane.getByText('还没有收藏文章。',{exact:true})).toBeVisible();
 await manage();page.once('dialog',dialog=>dialog.accept());await manager.getByRole('button',{name:'取消订阅',exact:true}).click();
 await expect(manager.getByText('还没有订阅源。',{exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'书架',exact:true}).click();
 await expect(page.getByRole('heading',{name:'继续阅读',exact:true})).toBeVisible();
 assert.equal(rows.length,0);assert.deepEqual(errors,[]);
 console.log('PASS: grouped subscriptions, article reader, unread and favorites, distinct reading history, history deep link, group changes, pause/resume, refresh error, unsubscribe, and retained bookshelf continue-reading.');
}finally{await browser.close();}
