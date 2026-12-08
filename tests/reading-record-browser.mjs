import {chromium} from '@playwright/test';
import {spawnSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from './cloudflare-local.mjs';
const server=await startLocalCloudflare(),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const context=await browser.newContext({viewport:{width:1366,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const rpc=async(method,args={})=>{const r=await context.request.post(`${server.base}/api/rpc`,{headers:{origin:server.base},data:{method,args}});assert.equal(r.status(),200,await r.text());return (await r.json()).data;};
 await context.request.post(`${server.base}/api/auth/sign-in/anonymous`,{headers:{origin:server.base},data:{}});const owner=(await rpc('bootstrap_profile')).profile.id;
 const item=await rpc('add_shelf_entry',{p_metadata:{title:'记录删除验收',author:'测试作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null},p_status:'reading'}),book=await rpc('register_shelf_book',{p_entry_id:item.id});
 // Six completed visits with thirty confirmed 20-second segments each; local isolated D1 only.
 const sql=[],quote=s=>"'"+s.replaceAll("'","''")+"'",start=Date.parse('2026-10-10T02:00:00Z');
 for(let i=0;i<6;i++){
  const id=`browser-record-${i}`,at=start+i*700000;
  sql.push(`INSERT INTO reading_visits(id,user_id,room_id,book_id,client_id,epoch,seat_no,state,started_at,ended_at,last_tick,last_activity,lease_until,seconds) VALUES('${id}',${quote(owner)},'00000000-0000-4000-8000-000000000001',${quote(book.id)},'fixture','fixture',1,'reading',${at},${at+600000},${at+600000},${at+600000},${at+600000},600)`);
  for(let n=0;n<30;n++)sql.push(`INSERT INTO reading_segments VALUES('${id}:${n}','${id}',${quote(owner)},${quote(book.id)},${at+n*20000},${at+(n+1)*20000},20)`);
  sql.push(`INSERT INTO reading_notes VALUES('${id}',${quote(owner)},'笔记 ${i}',${at+600000})`);
 }
 sql.push(`INSERT INTO book_totals VALUES(${quote(owner)},${quote(book.id)},3600)`,`INSERT INTO daily_totals VALUES(${quote(owner)},'2026-10-10',3600)`);
 const file=`${server.root}/record-fixture.sql`;await writeFile(file,sql.join(';\n')+';');
 const fixture=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config',server.config,'--persist-to',server.persist,'--file',file],{encoding:'utf8'});assert.equal(fixture.status,0,fixture.stdout+fixture.stderr);
 await page.goto(`${server.base}/bookshelf`);await page.getByRole('button',{name:'查看 记录删除验收',exact:true}).click();await page.getByRole('tab',{name:'阅读记录',exact:true}).click();await page.locator('.journal-entry').first().waitFor();assert.equal(await page.locator('.journal-entry').count(),5);
 await page.getByRole('navigation',{name:'阅读记录分页',exact:true}).getByRole('button',{name:'下一页',exact:true}).click();await page.getByText('第 2 / 2 页 · 共 6 条').waitFor();
 await page.getByRole('button',{name:'删除阅读记录',exact:true}).click();await page.getByRole('button',{name:'取消删除记录',exact:true}).click();assert.equal((await rpc('my_reading_history_page')).total,6);
 await page.getByRole('button',{name:'删除阅读记录',exact:true}).click();await page.screenshot({path:`${server.root}/record-delete-confirm.png`});await page.getByRole('button',{name:'确认删除记录',exact:true}).click();await page.getByText('第 1 / 1 页 · 共 5 条').waitFor();
 assert.equal((await rpc('get_personal_shelf_entry',{p_entry_id:item.id})).seconds,3000);await page.getByRole('tab',{name:'概览',exact:true}).click();await page.getByText('00:50:00',{exact:true}).waitFor();await page.getByRole('tab',{name:'阅读记录',exact:true}).click();await page.locator('.journal-entry').first().waitFor();assert.equal(await page.locator('.journal-entry').count(),5);
 await page.locator('.shelf-dialog-close').click();await page.goto(server.base);await page.getByRole('button',{name:'账户与资料',exact:true}).click();await page.getByRole('menuitem',{name:'个人资料',exact:true}).click();
 const profile=page.getByRole('dialog',{name:'书房操作'});
 await profile.getByRole('heading',{name:'我的时间书架',exact:true}).waitFor();
 await profile.getByRole('heading',{name:'每一次阅读',exact:true}).waitFor();
 assert.equal(await profile.getByText(/真实书籍的阅读时间|单次实际阅读满 10 分钟才保存记录/).count(),0);
 await page.locator('.one-line-entry').first().getByRole('button',{name:'删除阅读记录',exact:true}).click();await page.locator('.one-line-entry').first().getByRole('button',{name:'确认删除记录',exact:true}).click();await page.getByText(/第 1 \/ 1 页 · 共 4 条/).first().waitFor();
 assert.equal((await rpc('reading_summary')).totalSeconds,2400);assert.equal((await rpc('my_reading_one_lines_page')).total,4);await page.screenshot({path:`${server.root}/records-after-delete.png`});
 await page.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:/或，回到自己的书房/}).click();await page.getByRole('region',{name:'本次选书'}).waitFor();await page.getByRole('button',{name:/记录删除验收.*选择/}).click();await page.getByRole('button',{name:/结束阅读/}).waitFor();
 await page.getByRole('button',{name:/结束阅读/}).click();await page.getByRole('heading',{name:'结束这次阅读',exact:true}).waitFor();assert.equal(await page.getByLabel('本次阅读笔记').count(),0);
 await page.getByRole('button',{name:'直接结束阅读',exact:true}).click();await page.getByRole('heading',{name:'这次阅读已结束。',exact:true}).waitFor();await page.getByText(/^本次已确认 \d{2}:\d{2}:\d{2}。$/).waitFor();
 assert.equal((await rpc('my_reading_history_page')).total,4);assert.equal((await rpc('reading_summary')).totalSeconds,2400);
 assert.deepEqual(errors,[]);console.log(`Reading record UI passed: five/page, cancellation, single deletion, note removal, page clamp, detail and profile totals refresh. ${server.root}`);
}finally{await browser.close();await server.stop();}
