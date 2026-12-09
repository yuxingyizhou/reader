import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';

const server=await startLocalCloudflare();
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const rpc=async(method,args={})=>{const r=await context.request.post(`${server.base}/api/rpc`,{headers:{origin:server.base},data:{method,args}});assert.equal(r.status(),200,await r.text());return (await r.json()).data;};
 await context.request.post(`${server.base}/api/auth/sign-in/anonymous`,{headers:{origin:server.base},data:{}});await rpc('bootstrap_profile');
 const titles=['中国纪事','很久很久以前，在某一个小镇','可能性的艺术：比较政治学三十讲','The Faceless Ones','遇见大国','悬崖边的树','瓦尔登湖','创造日本','How to Read a Book','逻辑新引','名侦探的献祭','两度','The Little Prince','局外人','月亮与六便士','活着','沉默的大多数','海边的卡夫卡','夜晚的潜水艇','房思琪的初恋乐园','A Room of One’s Own','远山淡影','百年孤独','明亮的夜晚'];
 const items=[];
 for(const title of titles)items.push(await rpc('add_shelf_entry',{p_metadata:{title,author:'示例作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null},p_status:'want'}));
 await page.goto(`${server.base}/bookshelf`);await page.getByText(/共 24 本/).waitFor();
 const spines=page.locator('.shelf-spine');assert.equal(await spines.count(),24,'Every book on the current page needs an accessible spine.');
 const shape=await spines.evaluateAll(nodes=>nodes.map(n=>({height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width,style:n.getAttribute('style'),title:n.querySelector('.shelf-spine-title')?.textContent,writing:getComputedStyle(n.querySelector('.shelf-spine-title')).writingMode})));
 assert.ok(shape.every(b=>b.height>=180&&b.height<=240));assert.ok(new Set(shape.map(b=>b.height)).size>2);assert.ok(new Set(shape.map(b=>b.width)).size>2);
 assert.equal(shape.find(b=>b.title===titles[1]).writing,'vertical-rl');assert.equal(shape.find(b=>b.title===titles[3]).writing,'horizontal-tb');
 const shelf=page.locator('.shelf-spines');assert.ok(await shelf.evaluate(n=>n.scrollWidth>n.clientWidth),'Full rows must scroll rather than discard books.');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The shelf must not cause whole-page overflow.');
 await shelf.screenshot({path:`${server.root}/spines-start.png`});await page.screenshot({path:`${server.root}/bookshelf-spines.png`,fullPage:true});
 const target=items[0];await page.getByRole('button',{name:`打开《${target.title}》的书籍详情`,exact:true}).focus();await page.keyboard.press('Enter');await page.getByRole('dialog').waitFor();await page.getByRole('heading',{name:target.title,exact:true}).waitFor();await page.locator('.shelf-dialog-close').click();
 await page.getByRole('button',{name:`查看 ${target.title}`,exact:true}).click();await page.getByRole('dialog').waitFor();await page.locator('.shelf-dialog-close').click();
 const original=await page.getByRole('button',{name:`打开《${target.title}》的书籍详情`,exact:true}).getAttribute('style');
 const sorted=page.waitForResponse(async r=>r.url().endsWith('/api/rpc')&&r.request().postDataJSON()?.method==='my_personal_shelf'&&r.request().postDataJSON()?.args?.p_sort==='title');
 await page.getByLabel('书架排序').selectOption('title');assert.equal((await sorted).status(),200);
 await page.waitForFunction(()=>document.querySelector('.shelf-grid')?.getAttribute('aria-busy')==='false');
 assert.equal(await page.getByRole('button',{name:`打开《${target.title}》的书籍详情`,exact:true}).getAttribute('style'),original);
 await shelf.evaluate(n=>n.scrollLeft=n.scrollWidth);await shelf.screenshot({path:`${server.root}/spines-end.png`});
 await page.setViewportSize({width:1366,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shelf.evaluate(n=>n.scrollLeft=0);await shelf.screenshot({path:`${server.root}/spines-1366.png`});
 const empty=await browser.newContext(),emptyPage=await empty.newPage();await emptyPage.goto(`${server.base}/bookshelf`);await emptyPage.getByRole('heading',{name:'书架还空着'}).waitFor();assert.equal(await emptyPage.locator('.shelf-spines').count(),0);await empty.close();
 assert.deepEqual(errors,[]);console.log(`Shelf browser checks passed: 24 spines, title layout, local scrolling, keyboard and cover detail opening, stable styles after sorting, empty shelf. Screenshots: ${server.root}`);
}finally{await browser.close();await server.stop();}
