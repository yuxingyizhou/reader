import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const item={id:'entry-1',bookId:null,title:'瓦尔登湖',author:'梭罗',isbn:null,coverUrl:null,intro:null,sourceUrl:null,status:'want',source:'weread',addedAt:'2026-10-01T00:00:00Z',lastReadAt:null,seconds:0,externalSeconds:0,amberSeconds:0,amberCreatedAt:null,externalProgress:null};
 let previewed=false,commits=0,anonymous=false;
 let releaseReload;const reloadBarrier=new Promise(resolve=>{releaseReload=resolve;});
 let holdDetail=false,releaseDetail;const detailBarrier=new Promise(resolve=>{releaseDetail=resolve;});
 await context.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),body=route.request().postDataJSON();let result;
  if(url.pathname==='/api/readyz')result={status:'ready',version:6};
  else if(url.pathname==='/api/session')result={user:{id:'test-user',isAnonymous:anonymous,role:'user'},expiresAt:'2099-01-01T00:00:00Z'};
  else if(url.pathname==='/api/bookshelf/config')result={wereadImportEnabled:true};
  else if(url.pathname.endsWith('/sync/preview')){assert.equal(body.apiKey,'wrk-browser-fixture');assert.deepEqual(body.externalIds,['wx-1']);previewed=true;result={preview:{token:'signed-fixture',expiresAt:'2099-01-01T00:00:00Z',failed:[],rows:[{entryId:'entry-1',externalId:'wx-1',title:item.title,previousStatus:'want',status:'read',previousSeconds:0,seconds:19000,progress:100,lastReadAt:'2026-10-11T00:00:00Z',previousReadAt:null}]}};}
  else if(url.pathname.endsWith('/sync/commit')){assert.deepEqual(body,{token:'signed-fixture'});commits++;Object.assign(item,{status:'read',externalSeconds:19000,amberSeconds:19000,externalProgress:100,lastReadAt:'2026-10-11T00:00:00Z',amberCreatedAt:'2026-10-11T01:00:00Z'});result={updated:1};}
  else if(body?.method==='bootstrap_profile')result={data:{profile:{id:'test-user',nickname:'测试用户'},soloRoomId:'room'}};
  else if(body?.method==='shelf_reading_context')result={data:null};
  else if(body?.method==='my_personal_shelf'){if(commits>0)await reloadBarrier;result={data:{items:[item],total:1,page:1,pages:1,pageSize:24,counts:{all:1,want:item.status==='want'?1:0,reading:0,read:item.status==='read'?1:0}}};}
  else if(body?.method==='my_weread_sync_targets')result={data:[{entryId:item.id,externalId:'wx-1',title:item.title,status:item.status,externalSeconds:item.externalSeconds,lastReadAt:null}]};
  else if(body?.method==='get_personal_shelf_entry'){if(holdDetail)await detailBarrier;result={data:item};}
  else result={data:null};
  await route.fulfill({contentType:'application/json',body:JSON.stringify(result)});
 });
 await page.goto(`${server.base}/bookshelf`);await page.getByText('共 1 本',{exact:false}).waitFor();
 await page.getByRole('button',{name:'同步微信读书',exact:true}).click({timeout:4000});
 const dialog=page.getByRole('dialog',{name:'同步微信读书'});await dialog.getByLabel('个人 API Key',{exact:true}).fill('wrk-browser-fixture');await dialog.getByRole('button',{name:'预览更新',exact:true}).click();await dialog.getByRole('button',{name:'确认同步',exact:true}).waitFor();
 assert.equal(previewed,true);assert.equal(commits,0,'Preview must not apply updates.');assert.equal(await dialog.getByLabel('个人 API Key',{exact:true}).count(),0,'Key input should be discarded after preview.');
 assert.ok((await dialog.innerText()).includes('想读 → 已读'));assert.ok((await dialog.innerText()).includes('5小时'));
 await page.screenshot({path:`${server.root}/weread-sync-preview.png`});
 await dialog.getByRole('button',{name:'确认同步',exact:true}).click();await dialog.getByRole('status').filter({hasText:'已更新'}).waitFor();await dialog.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'查看 瓦尔登湖',exact:true}).click();const detail=page.getByRole('dialog',{name:'书籍详情'});await detail.waitFor();assert.ok((await detail.innerText()).includes('微信读书累计 05:16:40'),'Opening detail before the slow shelf refresh must show committed provider time, rather than cached zero.');releaseReload();assert.ok((await detail.innerText()).includes('取较大值'));assert.equal(await detail.getByRole('button',{name:'查看《瓦尔登湖》的琥珀',exact:true}).count(),1);
 assert.equal(await page.evaluate(()=>Object.values({...localStorage,...sessionStorage}).some(v=>v.includes('wrk-browser-fixture'))),false);assert.deepEqual(errors,[]);
 await detail.getByRole('button',{name:'关闭',exact:true}).click();holdDetail=true;await page.getByRole('button',{name:'查看 瓦尔登湖',exact:true}).click();await page.getByText('正在加载书籍详情…',{exact:true}).waitFor();await page.getByRole('button',{name:'同步微信读书',exact:true}).click();await dialog.waitFor();await dialog.getByLabel('个人 API Key',{exact:true}).waitFor();const pendingDetail=page.waitForResponse(r=>r.url().endsWith('/api/rpc')&&r.request().postDataJSON()?.method==='get_personal_shelf_entry');releaseDetail();await pendingDetail;await page.waitForTimeout(100);assert.equal(await page.getByRole('dialog',{name:'书籍详情'}).count(),0,'A late detail response must not cover a newer sync dialog.');await dialog.getByRole('button',{name:'关闭',exact:true}).click();
 anonymous=true;await page.reload();await page.getByRole('button',{name:'同步微信读书',exact:true}).click();await page.getByText('请先登录正式账户，再同步微信读书。',{exact:true}).waitFor();assert.equal(await page.getByLabel('个人 API Key',{exact:true}).count(),0);
 console.log(`WeRead sync browser passed: preview-only state, clear key, status/time changes, confirmation, private amber without public registration, guest guard. ${server.root}`);
}finally{await browser.close();await server.stop();}
