import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const base=process.env.LIBRARY_TEST_BASE||'http://localhost:3100';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined),headless:true});
const sourceId='00000000-0000-4000-8000-000000000001',bookId='00000000-0000-4000-8000-000000000002';
const article={id:'rss-article-1',title:'RSS测试文章',url:'https://openai.com/index/example/',summary:'来自订阅源的摘要。',imageUrl:'https://openai.com/test-article.png',content:{format:'html',value:'<p>来自订阅源的正文。</p><ol><li><a href="#topic">目录章节</a></li></ol><h3 id="topic">保留正文标题</h3><p>这里是安全正文。</p><iframe src="https://openai.com/test-frame.html"></iframe><img src="javascript:alert(1)" onerror="window.bad=true"><script>window.bad=true</script>'},publishedAt:'2026-12-01T01:00:00Z'};
article.content.value+='<p>这一段用于验证长文章滚动时操作栏会离开视野。</p>'.repeat(24);
const day=24*60*60*1000;
article.publishedAt=new Date(Date.now()-7*day).toISOString();
const olderArticle={...article,id:'older-rss-article',title:'45 天前的文章',url:'https://openai.com/index/older/',publishedAt:new Date(Date.now()-45*day).toISOString()};
const feed={url:'https://openai.com/news/rss.xml',title:'OpenAI News',iconUrl:'https://openai.com/test-avatar.png',description:'The OpenAI blog',siteUrl:'https://openai.com/news/',fetchedAt:new Date().toISOString(),items:[article,olderArticle]};
const empty={items:[],total:0,pages:1,page:1};
const categories=new Set();
let rows=[],blocked=false,stale=false,manualRefresh=false,calls=0,mark=null,openedAt=null,savedAt=null,rangeDays=30;
const openedFeeds=new Set(),refreshedFeeds=new Set(),clearedBatches=[];
const globalFixtureUrl='https://example.org/global-feed/';
let feishuSettings={enabled:true,time:'13:45',timezone:'Asia/Shanghai',configured:true,nextRunAt:Date.now()+day,revision:1,lastRun:null};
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
  else if(path==='/api/reader/uploads')value={items:[],total:0,page:1,pages:1};
  else if(path==='/api/library/rss'&&data.url.startsWith(globalFixtureUrl)){
   const source=Number(data.url.slice(globalFixtureUrl.length));
   openedFeeds.add(source);
   if(data.refresh)refreshedFeeds.add(source);
   const newest=source===47;
   const titles=newest&&data.refresh?['全站最新文章','第 47 源旧文章']:['来源 '+source+' 的文章','来源 '+source+' 的早期文章'];
   const age=newest?(data.refresh?5000:10*day):(48-source)*day/2;
   const latest=Date.now()-age;
   const entries=titles.map((title,index)=>({
    id:String(index),title,summary:'',url:data.url+'/'+index,publishedAt:new Date(latest-index*day).toISOString()
   }));
   value={...feed,url:data.url,items:source===0?data.before?entries.slice(1):entries.slice(0,1):entries,
    ...(source===0&&!data.before?{nextCursor:[latest,2]}:{})};
  }
  else if(path==='/api/library/rss'){
   if(!data.cacheOnly){calls++;manualRefresh=data.refresh===true;}
   if(blocked&&!data.cacheOnly)return route.fulfill({status:502,json:{error:{code:'RSS_UPSTREAM_BLOCKED'}}});
   const visible=feed.items.filter(item=>rangeDays===null||Date.parse(item.publishedAt)>=Date.now()-rangeDays*day);
   value={...feed,stale,items:data.summaries?visible.map(({content,...summary})=>summary):visible};
  }
  else if(path==='/api/library/rss/cache/clear'){clearedBatches.push(data.ids);value={cleared:data.ids.length,failed:0};}
  else if(path==='/api/library/rss/settings'){if(r.method()==='PATCH')rangeDays=data.days;value={days:rangeDays};}
  else if(path==='/api/library/rss/opml/preview')value={total:35,valid:35,invalid:0,skipped:0,upgraded:0,groups:data.keepGroups?1:0,sample:[{title:'导入来源 0',category:data.keepGroups?'导入分类':null}]};
  else if(path==='/api/library/rss/opml'){
   if(data.keepGroups)categories.add('导入分类');
   for(let index=0;index<35;index++)rows.push({
    id:crypto.randomUUID(),kind:'newsletter',title:'导入来源 '+index,
    category:data.keepGroups?'导入分类':null,status:'following',sourceUrl:feed.url,revision:1,tags:[],
   });
   value={added:35,skipped:0,invalid:0};
  }
  else if(path==='/api/library/rss/groups')value=[...categories].map(name=>({name,count:rows.filter(row=>row.category===name).length}));
  else if(path==='/api/library/rss/delete/preview'||path==='/api/library/rss/delete'){
   const selected=rows.filter(row=>data.selection.all||(data.selection.group?row.category===data.selection.group:data.selection.ids?.includes(row.id)));
   if(path.endsWith('/preview'))value={token:'test-preview',sources:selected.length,history:mark?1:0,starred:mark?.starred?1:0,published:0,sample:selected.map(row=>row.title).slice(0,5)};
   else{
    const removedIds=selected.map(row=>row.id);
    rows=rows.filter(row=>!removedIds.includes(row.id));
    if(data.selection.group)categories.delete(data.selection.group);
    if(removedIds.includes(sourceId)){mark=null;openedAt=null;}
    value={sources:removedIds.length,history:0,kept:0,removedIds};
   }
  }
  else if(path==='/api/library/rss/feishu'){
   if(r.method()==='PATCH')feishuSettings={...feishuSettings,time:data.time,timezone:data.timezone,enabled:data.enabled,revision:feishuSettings.revision+1};
   value=feishuSettings;
  }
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
  else if(path.startsWith('/api/library/rss/sources/')&&r.method()==='POST')value={items:[]};
  else if(path==='/api/library/content'){
   if(r.method()==='POST'){const item={...data,id:sourceId,revision:1,tags:[]};rows.push(item);if(item.category)categories.add(item.category);value=item;}
   else{
    const query=url.searchParams.get('query')||'',category=url.searchParams.get('category');
    const matching=rows.filter(row=>(!category||row.category===category)&&row.title.includes(query));
    const limit=Number(url.searchParams.get('limit')||24),pages=Math.max(1,Math.ceil(matching.length/limit)),page=Math.min(Number(url.searchParams.get('page')||1),pages);
    value={items:matching.slice((page-1)*limit,page*limit),total:matching.length,pages,page};
   }
  }
  else if(path==='/api/library/content/'+sourceId){
   if(r.method()==='PATCH'){rows=rows.map(row=>({...row,...data,revision:row.revision+1}));if(rows[0].category)categories.add(rows[0].category);value=rows[0];}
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
 const manager=page.getByRole('dialog',{name:'订阅源管理'});
 const manage=()=>page.getByRole('button',{name:'订阅源管理',exact:true}).click();
 async function sourceMenu(name){
  await manager.getByRole('button',{name:/的操作$/}).first().click();
  await manager.getByRole('menuitem',{name,exact:true}).click();
 }
 const rangeInput=manager.getByRole('spinbutton',{name:'文章显示范围（天）'});
 async function saveRange(days){
  await rangeInput.fill(days===null?'':String(days));
  const saving=page.waitForResponse(response=>response.url().endsWith('/api/library/rss/settings')&&response.request().method()==='PATCH');
  await manager.getByRole('button',{name:'保存范围',exact:true}).click();
  assert.ok((await saving).ok());
  await expect(rangeInput).toBeEnabled();
  await page.keyboard.press('Escape');
 }
 const row=()=>pane.getByRole('button',{name:/RSS测试文章/});
 await row().click();
 const original=reader.getByRole('link',{name:'前往原站',exact:true});
 await expect(original).toHaveAttribute('href',article.url);
 await page.setViewportSize({width:1920,height:1080});
 const workspace=await pane.locator('..').boundingBox();
 assert.ok(workspace.width>=1920*.9,'RSS should use most of the desktop window');
 assert.ok((await reader.boundingBox()).width>(await pane.boundingBox()).width,'RSS should give the reader the widest column');
 await expect(original).toBeInViewport();
 assert.ok(await reader.evaluate(element=>{element.scrollTop=450;return element.scrollTop>=400;}));
 await expect(original).not.toBeInViewport();
 await reader.evaluate(element=>{element.scrollTop=0;});
 await page.context().route(article.url,route=>route.fulfill({body:'Original article'}));
 const [originalTab]=await Promise.all([page.waitForEvent('popup'),original.click()]);
 await originalTab.waitForURL(article.url);
 await originalTab.close();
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
 await expect(pane.getByRole('button',{name:/45 天前的文章/})).toHaveCount(0);
 await manage();
 await expect(rangeInput).toHaveValue('30');
 const feishu=manager.getByRole('region',{name:'飞书每日简报'});
 const hour=feishu.getByRole('spinbutton',{name:'小时',exact:true});
 const minute=feishu.getByRole('spinbutton',{name:'分钟',exact:true});
 const webhook=feishu.getByLabel('机器人 Webhook');
 await expect(hour).toHaveValue('13');
 await expect(minute).toHaveValue('45');
 await expect(hour).toHaveAttribute('max','23');
 await expect(minute).toHaveAttribute('max','59');
 await hour.fill('24');
 await expect(feishu.getByRole('button',{name:'保存设置',exact:true})).toBeDisabled();
 await hour.fill('13');
 await minute.press('ArrowUp');
 await expect(minute).toHaveValue('46');
 const desktopTime=await hour.boundingBox(),desktopWebhook=await webhook.boundingBox();
 assert.ok(desktopWebhook.x>desktopTime.x&&Math.abs(desktopWebhook.y-desktopTime.y)<5,'Feishu time and credentials should align across two columns');
 await page.screenshot({path:'artifacts/rss-workspace/feishu-desktop.png'});
 await page.setViewportSize({width:390,height:844});
 const mobileTime=await hour.boundingBox(),mobileWebhook=await webhook.boundingBox();
 assert.ok(Math.abs(mobileWebhook.x-mobileTime.x)<5&&mobileWebhook.y>mobileTime.y,'Feishu fields should stack in one column on mobile');
 assert.ok(await manager.evaluate(element=>element.scrollWidth<=element.clientWidth));
 await hour.fill('23');
 await minute.fill('59');
 await page.screenshot({path:'artifacts/rss-workspace/feishu-mobile.png'});
 await feishu.getByRole('button',{name:'保存设置',exact:true}).click();
 await expect(feishu.getByRole('status')).toHaveText('设置已保存。');
 assert.equal(feishuSettings.time,'23:59');
 await page.keyboard.press('Escape');
 await manage();
 await expect(hour).toHaveValue('23');
 await expect(minute).toHaveValue('59');
 await hour.fill('0');
 await minute.fill('0');
 await feishu.getByRole('button',{name:'保存设置',exact:true}).click();
 await expect(feishu.getByRole('status')).toHaveText('设置已保存。');
 assert.equal(feishuSettings.time,'00:00');
 await page.setViewportSize({width:1920,height:1080});
 await saveRange(60);
 await expect(pane.getByRole('button',{name:/45 天前的文章/})).toBeVisible();
 await manage();
 await expect(rangeInput).toHaveValue('60');
 const upstreamBeforeRange=calls;
 await saveRange(null);
 await expect(pane.getByRole('button',{name:/45 天前的文章/})).toBeVisible();
 assert.equal(calls,upstreamBeforeRange);
 await manage();
 await expect(rangeInput).toHaveValue('');
 await saveRange(3);
 await expect(pane.getByText('订阅源暂时没有文章。',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'收藏',exact:true}).click();
 await expect(row()).toBeVisible();
 await expect(pane.getByRole('link',{name:'原文链接',exact:true})).toHaveAttribute('href',article.url);
 await page.getByRole('link',{name:'管理收藏'}).click();
 const timeline=page.getByRole('region',{name:'RSS 收藏时间列表'});
 const favoriteSource=timeline.getByRole('link',{name:article.title,exact:true});
 await expect(favoriteSource).toHaveAttribute('href',article.url);
 await expect(favoriteSource).toHaveAttribute('target','_blank');
 const [favoriteTab]=await Promise.all([page.waitForEvent('popup'),favoriteSource.click()]);
 await favoriteTab.waitForURL(article.url);
 await favoriteTab.close();
 await timeline.getByRole('link',{name:'站内阅读',exact:true}).click();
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
 await expect(pane.getByRole('searchbox',{name:'搜索文章'})).toBeVisible();
 await page.getByRole('button',{name:'订阅源与筛选'}).click();
 await expect(page.getByRole('complementary',{name:'订阅源与筛选'})).toBeVisible();
 await page.setViewportSize({width:1440,height:1000});

 await manage();await sourceMenu('编辑名称和分组');
 await expect(manager.getByLabel('订阅名称')).toHaveValue('我的 OpenAI');
 await manager.getByLabel('订阅名称').fill('OpenAI 新闻');
 await manager.getByLabel('分组',{exact:true}).fill('新闻');await manager.getByRole('button',{name:'保存订阅源'}).click();
 await expect(manager.getByText('新闻 · 订阅中')).toBeVisible();
 await sourceMenu('暂停');await expect(manager.getByText('新闻 · 已暂停')).toBeVisible();
 await page.keyboard.press('Escape');const before=calls;
 await page.getByRole('button',{name:/OpenAI 新闻.*已暂停/}).click();
 await expect(page.getByRole('button',{name:'刷新文章'})).toBeDisabled();assert.equal(calls,before);
 blocked=true;await manage();await sourceMenu('恢复');
 await expect(manager.getByText('新闻 · 订阅中')).toBeVisible();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'刷新文章'}).click();
 await expect(pane.getByRole('alert')).toContainText('拒绝');
 await expect(pane.getByRole('alert')).toContainText('OpenAI 新闻');
 assert.equal(manualRefresh,true);
 blocked=false;
 await manage();await saveRange(30);
 stale=true;
 await page.getByRole('button',{name:'刷新文章'}).click();
 await expect(pane.getByRole('status')).toContainText('已显示缓存文章');
 await expect(pane.getByRole('button',{name:/RSS测试文章/})).toBeVisible();
 await expect(pane.getByRole('alert')).toHaveCount(0);
 stale=false;blocked=true;
 assert.equal(rows.length,1);
 await page.getByRole('link',{name:'管理收藏'}).click();
 await timeline.getByRole('button',{name:'收藏操作'}).click();await timeline.getByRole('menuitem',{name:'取消收藏',exact:true}).click();
 await expect(timeline.getByText('还没有 RSS 收藏。',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'订阅管理',exact:true}).click();
 await page.getByRole('button',{name:'收藏',exact:true}).click();
 await expect(pane.getByText('还没有收藏文章。',{exact:true})).toBeVisible();
 await manage();await sourceMenu('取消订阅');
 const unsubscribe=page.getByRole('dialog',{name:'删除订阅',exact:true});
 await unsubscribe.getByRole('button',{name:'确认删除'}).click();
 await expect(manager.getByText('还没有订阅源。',{exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'导入 OPML',exact:true}).click();
 const importer=page.getByRole('dialog',{name:'导入 OPML'});
 await importer.getByLabel('OPML 文件').setInputFiles({name:'feeds.opml',mimeType:'application/xml',buffer:Buffer.from('<opml><body/></opml>')});
 await expect(importer.getByRole('status')).toContainText('共 35 个来源');
 await importer.getByRole('button',{name:'导入 35 个订阅源'}).click();
 await expect(importer.getByRole('status')).toHaveText('已导入 35 个订阅源。');
 await importer.getByRole('button',{name:'完成',exact:true}).click();
 const sidebar=page.getByRole('complementary',{name:'订阅源与筛选'});
 const lastSource=sidebar.getByText('导入来源 34',{exact:true});
 await expect(lastSource).toBeVisible();
 await lastSource.scrollIntoViewIfNeeded();
 assert.ok(await sidebar.evaluate(element=>element.scrollTop>0));
 await expect(sidebar.getByRole('navigation',{name:'订阅源分页'})).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 const sourceToggle=page.getByRole('button',{name:'订阅源与筛选',exact:true});
 await sourceToggle.click();
 await lastSource.scrollIntoViewIfNeeded();
 assert.ok(await sidebar.evaluate(element=>element.scrollHeight>element.clientHeight&&element.scrollTop>0));
 await page.getByRole('button',{name:'关闭订阅源',exact:true}).click();
 await page.setViewportSize({width:1440,height:1000});
 await manage();
 await expect(manager.getByRole('article')).toHaveCount(35);
 const sourceList=manager.getByRole('region',{name:'订阅源列表'});
 assert.ok(await sourceList.evaluate(list=>list.scrollHeight>list.clientHeight*2&&list.clientHeight<=innerHeight*.4+1));
 const firstSource=manager.getByRole('article').first();
 const sourceName=firstSource.getByText('导入来源 0',{exact:true});
 const sourceActions=firstSource.getByRole('button',{name:'导入来源 0的操作'});
 const desktopName=await sourceName.boundingBox(),desktopActions=await sourceActions.boundingBox();
 assert.ok(desktopActions.x>desktopName.x&&Math.abs((desktopActions.y+desktopActions.height/2)-(desktopName.y+desktopName.height/2))<4,'Keep subscription details and actions on one desktop row');
 await page.setViewportSize({width:390,height:844});
 const mobileName=await sourceName.boundingBox(),mobileActions=await sourceActions.boundingBox();
 assert.ok(mobileActions.y>mobileName.y,'Move source actions under details on a narrow screen');
 assert.ok(await manager.evaluate(element=>element.scrollWidth<=element.clientWidth));
 await page.setViewportSize({width:1440,height:1000});
 const bottomSource=sourceList.getByRole('button',{name:'导入来源 34的操作'});
 await bottomSource.scrollIntoViewIfNeeded();
 assert.ok(await sourceList.evaluate(list=>list.scrollTop>0));
 await bottomSource.click();
 const bottomMenu=sourceList.getByRole('menu',{name:'导入来源 34的操作'});
 await expect(bottomMenu.getByRole('menuitem',{name:'取消订阅'})).toBeInViewport();
 const [menuBox,listBox]=await Promise.all([bottomMenu.boundingBox(),sourceList.boundingBox()]);
 assert.ok(menuBox.y>=listBox.y&&menuBox.y+menuBox.height<=listBox.y+listBox.height);
 await bottomSource.click();
 await expect(manager.getByRole('navigation',{name:'管理订阅源分页'})).toHaveCount(0);
 await manager.getByRole('searchbox',{name:'搜索订阅源'}).fill('导入来源 34');
 await expect(manager.getByText('导入来源 34',{exact:true})).toBeVisible();
 await manager.getByRole('combobox',{name:'管理分类'}).selectOption('导入分类');
 await manager.getByRole('button',{name:'删除整个分类'}).click();
 const deleting=page.getByRole('dialog',{name:'删除整个分类「导入分类」'});
 await expect(deleting.getByText(/涉及 35 个订阅/)).toBeVisible();
 await deleting.getByRole('button',{name:'确认删除'}).click();
 await expect(manager.getByText('没有匹配的订阅源。',{exact:true})).toBeVisible();
 await manager.getByRole('searchbox',{name:'搜索订阅源'}).fill('');
 await expect(manager.getByText('还没有订阅源。',{exact:true})).toBeVisible();
 assert.equal(rows.length,0);
 await page.keyboard.press('Escape');
 rows=Array.from({length:49},(_,index)=>({id:'00000000-0000-4000-8001-'+String(index).padStart(12,'0'),kind:'newsletter',title:'全量来源 '+index,
  category:'全量测试',status:index===48?'paused':'following',sourceUrl:globalFixtureUrl+index,revision:1,tags:[]}));
 await page.goto(base+'/bookshelf?manageTab=newsletters');
 await expect(pane.getByRole('heading',{name:'全部文章'})).toBeVisible();
 await expect.poll(()=>openedFeeds.size,{timeout:7000}).toBe(48);
 const articleList=pane.getByRole('list').first();
 await expect(articleList.getByRole('button').first()).toContainText('来源 46 的文章');
 await expect(pane.getByRole('button',{name:'刷新文章'})).toBeEnabled();
 await pane.getByRole('button',{name:'刷新文章'}).click();
 await expect.poll(()=>refreshedFeeds.size,{timeout:7000}).toBe(48);
 await expect(articleList.getByRole('button').first()).toContainText('全站最新文章');
 assert.equal(openedFeeds.has(48),false);
 assert.equal(refreshedFeeds.has(48),false);
 const searchesBefore=openedFeeds.size;
 await pane.getByRole('searchbox',{name:'搜索文章'}).fill('来源 0 的早期文章');
 await expect(articleList.getByRole('button',{name:/来源 0 的早期文章/})).toBeVisible();
 assert.equal(openedFeeds.size,searchesBefore);
 await pane.getByRole('searchbox',{name:'搜索文章'}).fill('');
 await sidebar.getByRole('button',{name:/^全量来源 3(?:\s|$)/}).click();
 await expect(pane.getByRole('heading',{name:'全量来源 3',exact:true})).toBeVisible();
 refreshedFeeds.clear();
 await pane.getByRole('button',{name:'刷新文章'}).click();
 await expect(pane.getByRole('button',{name:'刷新文章'})).toBeEnabled();
 assert.deepEqual([...refreshedFeeds],[3]);
 await manage();
 await manager.getByRole('searchbox',{name:'搜索订阅源'}).fill('全量来源 3');
 await manager.getByRole('button',{name:'清除刷新缓存'}).click();
 await expect(manager.getByText('刷新缓存已清除。',{exact:true})).toBeVisible();
 assert.deepEqual(clearedBatches.map(ids=>ids.length),[20,20,9]);
 assert.deepEqual(clearedBatches.flat(),rows.map(row=>row.id));
 await page.keyboard.press('Escape');
 await expect(pane.getByText('刷新缓存已清除，点击刷新可检查新文章。',{exact:true})).toBeVisible();
 await expect(articleList.getByRole('button')).toHaveCount(2);
 await manage();
 await manager.getByRole('searchbox',{name:'搜索订阅源'}).fill('全量来源 3');
 await manager.getByRole('button',{name:'删除全部订阅'}).click();
 const deleteAll=page.getByRole('dialog',{name:'删除全部订阅',exact:true});
 await expect(deleteAll.getByText(/涉及 49 个订阅/)).toBeVisible();
 await deleteAll.getByRole('button',{name:'取消',exact:true}).click();
 assert.equal(rows.length,49);
 await manager.getByRole('button',{name:'删除全部订阅'}).click();
 await deleteAll.getByRole('button',{name:'确认删除'}).click();
 await expect(manager.getByText('已删除 49 个订阅，保留 0 篇收藏。',{exact:true})).toBeVisible();
 assert.equal(rows.length,0);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'书架',exact:true}).click();
 await expect(page.getByRole('heading',{name:'继续阅读',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'继续阅读《继续读这本书》'}).click();
 await expect(page.getByText('原版本在此设备不可用。',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'查看可用版本'}).click();
 await page.waitForURL(url=>url.pathname.startsWith('/read')&&url.searchParams.get('versions')==='1'&&url.searchParams.get('version')==='a'.repeat(64));
 assert.equal(rows.length,0);assert.deepEqual(errors,[]);
 console.log('PASS: subscription range and uncapped favorite links, article reader and scrolling, history, grouping, pause/resume, refresh errors, unsubscribe, and bookshelf continue-reading.');
}finally{await browser.close();}
