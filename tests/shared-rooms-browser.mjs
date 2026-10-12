// Isolated real Worker/D1 + exported UI. No production users or books are made.
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {startLocalCloudflare} from './cloudflare-local.mjs';
const server=await startLocalCloudflare();let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.addInitScript(()=>localStorage.setItem('reading-low-power','true'));
 await context.request.post(server.base+'/api/auth/sign-in/anonymous',{headers:{origin:server.base},data:{}});
 const rpc=async(method,args={})=>{const r=await context.request.post(server.base+'/api/rpc',{headers:{origin:server.base},data:{method,args}});assert.equal(r.status(),200,await r.text());return (await r.json()).data;};
 await rpc('bootstrap_profile');const book=await rpc('add_book',{p_title:'多人房型回归',p_author:'本地测试'});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.routeWebSocket('**/api/ws/rooms/**',ws=>ws.close());
 await page.goto(server.base);await page.getByRole('heading',{name:/独自阅读/}).waitFor();
 await page.getByRole('button',{name:'共读书房',exact:true}).click();
 await page.getByRole('button',{name:'创建我的共读房'}).click();
 const selector=page.getByLabel('共读房型');assert.deepEqual(await selector.locator('option').evaluateAll(items=>items.map(x=>x.value)),['2','6']);
 await selector.selectOption('2');await page.getByLabel('书房名称').fill('双人布局回归');await page.getByRole('button',{name:'点亮这间书房'}).click();
 await page.getByRole('button',{name:book.title,exact:false}).click();await page.getByRole('heading',{name:'双人布局回归',exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('[data-seat-number]').length===2);
 const myRooms=await rpc('list_my_rooms');assert.equal(myRooms[0].capacity,2);
 await page.getByRole('button',{name:'房间',exact:true}).click();
 // WebSocket messages are blocked: the selector must still refresh the scene
 // from its explicit HTTP snapshot, rather than wait for a heartbeat.
 await page.getByLabel('切换共读房型').selectOption('6');
 await page.getByRole('alertdialog').getByRole('button',{name:'知道了'}).click();
 await page.waitForFunction(()=>document.querySelectorAll('[data-seat-number]').length===6,null,{timeout:5000});
 assert.equal(await page.getByLabel('切换共读房型').inputValue(),'6');assert.equal((await rpc('list_my_rooms'))[0].capacity,6);
 await page.getByRole('button',{name:'关闭',exact:true}).click();await page.screenshot({path:server.root+'/six-room-ui.png'});
 await page.getByRole('button',{name:'个人资料',exact:true}).click();
 for(const name of ['小狐狸','小棕熊','小兔子','熊猫','小绵羊','垂耳小狗'])assert.equal(await page.getByRole('button',{name,exact:true}).count(),1);
 await page.getByRole('button',{name:'小兔子',exact:true}).click();await page.getByRole('button',{name:'保存用户名与角色'}).click();
 await page.getByRole('button',{name:'保存用户名与角色'}).waitFor({state:'hidden'});
 assert.equal((await rpc('bootstrap_profile')).profile.avatar,'rabbit');
 assert.deepEqual(errors,[]);console.log('PASS actual UI creates two-seat room, switches to six without WS, retires ten-seat choice and saves reference avatars');
}finally{await browser?.close();await server.stop();}
