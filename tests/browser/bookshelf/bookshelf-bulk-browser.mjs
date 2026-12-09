import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';

const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1366,height:1000}}),page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 const rpc=async(method,args={})=>{const r=await context.request.post(`${server.base}/api/rpc`,{headers:{origin:server.base},data:{method,args}});assert.equal(r.status(),200,await r.text());return (await r.json()).data;};
 await context.request.post(`${server.base}/api/auth/sign-in/anonymous`,{headers:{origin:server.base},data:{}});await rpc('bootstrap_profile');const items=[];
 for(let i=0;i<26;i++)items.push(await rpc('add_shelf_entry',{p_metadata:{title:`书架测试 ${String(i).padStart(2,'0')}`,author:'示例作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null},p_status:i<2?'reading':'want'}));
 await page.goto(`${server.base}/bookshelf`);await page.getByText(/共 26 本/).waitFor();
 await page.getByRole('button',{name:'批量删除',exact:true}).click();
 assert.equal(await page.getByRole('checkbox',{name:/选择《/}).count(),24);
 const target=(await rpc('my_personal_shelf')).items[0];await page.getByRole('checkbox',{name:`选择《${target.title}》`,exact:true}).check();
 await page.getByRole('button',{name:'删除所选',exact:true}).click();await page.getByRole('dialog',{name:'彻底删除书籍'}).waitFor();await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await rpc('my_personal_shelf')).total,26);
 await page.getByRole('checkbox',{name:'全选当前页',exact:true}).check();assert.equal(await page.getByRole('checkbox',{name:/选择《/}).evaluateAll(nodes=>nodes.filter(n=>n.checked).length),24);
 await page.getByRole('checkbox',{name:'全选当前页',exact:true}).uncheck();await page.getByRole('checkbox',{name:`选择《${target.title}》`,exact:true}).check();
 await page.getByRole('button',{name:'下一页',exact:true}).click();await page.getByText('第 2 / 2 页 · 共 26 本').waitFor();assert.equal(await page.getByRole('checkbox',{name:/选择《/}).evaluateAll(nodes=>nodes.filter(n=>n.checked).length),0);
 await page.getByRole('button',{name:'上一页',exact:true}).click();await page.getByText('第 1 / 2 页 · 共 26 本').waitFor();
 const first=await rpc('my_personal_shelf');assert.ok(first.items.slice(0,2).every(b=>b.status==='reading'));
 const coverOrder=await page.locator('.shelf-book').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-entry-id'))),spineOrder=await page.locator('.shelf-spine').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
 assert.deepEqual(coverOrder,first.items.map(i=>i.id));assert.deepEqual(spineOrder,first.items.map(i=>`打开《${i.title}》的书籍详情`));
 const victims=first.items.slice(0,2);for(const item of victims)await page.getByRole('checkbox',{name:`选择《${item.title}》`,exact:true}).check();
 await page.getByRole('button',{name:'删除所选',exact:true}).click();await page.screenshot({path:`${server.root}/bulk-remove-confirm.png`});await page.getByRole('button',{name:'确认删除 2 本',exact:true}).click();await page.getByText(/已彻底删除 2 本书/).waitFor();await page.getByText(/共 24 本/).waitFor();assert.equal((await rpc('my_removed_shelf')).total,0);
 await rpc('hide_shelf_entry',{p_entry_id:first.items[2].id});await page.getByRole('button',{name:'已移除的书',exact:true}).click();await page.getByRole('button',{name:'查看 '+first.items[2].title,exact:true}).click();await page.getByRole('button',{name:'彻底删除',exact:true}).click();await page.getByRole('button',{name:'确认删除 1 本',exact:true}).click();await page.getByText(/已彻底删除 1 本书/).waitFor();await page.getByRole('button',{name:'返回书架',exact:true}).click();await page.getByText(/共 23 本/).waitFor();
 const csv='title,author,status\n批量导入一,导入作者,want\n批量导入二,导入作者,want\n批量导入三,导入作者,want';
 async function preview(){await page.getByRole('button',{name:'添加 / 导入书籍',exact:true}).click();await page.getByRole('button',{name:'文件导入',exact:true}).click();await page.getByLabel('书单文件').setInputFiles({name:'books.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});await page.getByRole('heading',{name:'确认导入书目',exact:true}).waitFor();}
 await preview();await page.getByRole('checkbox',{name:'修改状态 0',exact:true}).check();await page.getByRole('checkbox',{name:'修改状态 2',exact:true}).check();await page.getByLabel('批量修改阅读状态',{exact:true}).selectOption('reading');
 assert.equal(await page.getByLabel('导入状态 0',{exact:true}).inputValue(),'reading');assert.equal(await page.getByLabel('导入状态 1',{exact:true}).inputValue(),'want');assert.equal(await page.getByLabel('导入状态 2',{exact:true}).inputValue(),'reading');
 await page.screenshot({path:`${server.root}/import-bulk-status.png`});await page.getByRole('button',{name:'确认并导入',exact:true}).click();await page.getByText('导入已完成。',{exact:false}).waitFor();assert.equal(await page.getByLabel('批量修改阅读状态',{exact:true}).isDisabled(),true);await page.locator('.shelf-dialog-close').click();
 const imported=await rpc('my_personal_shelf',{p_query:'批量导入'});assert.equal(imported.total,3);assert.equal(imported.items.find(i=>i.title==='批量导入一').status,'reading');assert.equal(imported.items.find(i=>i.title==='批量导入二').status,'want');assert.equal(imported.items.find(i=>i.title==='批量导入三').status,'reading');
 await preview();await page.getByLabel('导入操作 0',{exact:true}).selectOption('update');assert.equal(await page.getByRole('checkbox',{name:'修改状态 0',exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('批量修改阅读状态',{exact:true}).isDisabled(),true);await page.locator('.shelf-dialog-close').click();
 await page.getByRole('button',{name:/^想读 /}).click();await page.getByRole('button',{name:'查看 批量导入二',exact:true}).click();await page.getByLabel('阅读状态',{exact:true}).selectOption('reading');
 await page.waitForFunction(()=>document.querySelector('select[aria-label="阅读状态"]')?.value==='reading'&&!document.querySelector('select[aria-label="阅读状态"]')?.disabled&&document.querySelector('.shelf-grid')?.getAttribute('aria-busy')==='false');
 await page.getByRole('button',{name:'彻底删除',exact:true}).click();await page.getByRole('button',{name:'确认删除 1 本',exact:true}).click();await page.getByText(/已彻底删除 1 本书/).waitFor();assert.equal((await rpc('my_personal_shelf',{p_query:'批量导入二'})).total,0);
 assert.deepEqual(errors,[]);console.log(`Bulk shelf browser passed: page-scoped selection, cancel, permanent batch and single delete after filtered status change, reading priority, matching spine/cover order, selected import status, preserved existing status. Screenshots: ${server.root}`);
}finally{await browser.close();await server.stop();}
