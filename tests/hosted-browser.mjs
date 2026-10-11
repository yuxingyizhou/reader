// Historical Supabase browser fixture. New real Worker checks live in cloudflare-live-browser.mjs.
import {chromium,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const base=process.env.BASE_URL||'http://localhost:3121';
if(process.env.HOSTED_SMOKE_CONFIRMED!=='yes')throw new Error('This test creates two visitor identities and short reading records. Set HOSTED_SMOKE_CONFIRMED=yes only for the project you intend to test.');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const contexts=[],readers=[],checks=[];
const report={date:new Date().toISOString(),checks,pageErrors:[],rpcErrors:[],commands:[],passed:false};
async function createReader(label){
 const context=await browser.newContext({viewport:{width:1366,height:900}});contexts.push(context);const page=await context.newPage();
 const reader={label,page,token:null,visit:null,room:null,bootstrap:null,summary:null,restSnapshot:null};readers.push(reader);
 page.on('pageerror',e=>report.pageErrors.push({reader:label,message:e.message}));
 page.on('response',async response=>{try{
  const path=new URL(response.url()).pathname;
  if(path==='/auth/v1/signup'&&response.ok()){reader.token=(await response.json()).access_token;}
  if(path.startsWith('/rest/v1/rpc/')){
   const data=await response.json();if(!response.ok()){report.rpcErrors.push({reader:label,rpc:path.split('/').pop(),message:data.message||response.statusText()});return;}
   if(path.endsWith('/bootstrap_profile'))reader.bootstrap=data;
   if(path.endsWith('/reading_summary'))reader.summary=data;
   if(['join_book_session','reading_command','book_room_snapshot','finish_book_session'].some(name=>path.endsWith('/'+name))&&data.room){reader.room=data.room;if(data.visit)reader.visit=data.visit;if(path.endsWith('/reading_command')||path.endsWith('/finish_book_session')){reader.restSnapshot=data;report.commands.push({reader:label,action:response.request().postDataJSON()?.p_action,seq:data.visit?.seq,state:data.visit?.state||'ended',seconds:data.visitSeconds});}}
  }
 }catch{/* Reporting must never alter app traffic or reveal auth payloads. */}});
 await page.goto(base,{waitUntil:'networkidle'});await expect(page.getByRole('heading',{name:/独自阅读，\s*也有陪伴。/})).toBeVisible();
 await expect.poll(()=>reader.bootstrap?.profile.id,{timeout:20000}).toBeTruthy();
 return reader;
}
async function rpc(reader,name,args){
 if(!reader.token)throw new Error('Missing visitor session');
 const response=await reader.page.request.post(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`,{headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,Authorization:`Bearer ${reader.token}`},data:args,timeout:10000});
 if(!response.ok()){const data=await response.json();throw new Error(data.message||`RPC ${name}: ${response.status()}`);}return response.json();
}
async function selectBook(reader){await reader.page.getByRole('button',{name:'进入公共书房'}).click();await expect(reader.page.getByRole('heading',{name:'这次，读哪一本？'})).toBeVisible();await reader.page.getByLabel('书名',{exact:true}).fill('活着');await reader.page.getByLabel('作者',{exact:true}).fill('余华');await reader.page.getByRole('button',{name:'选这本书，开始阅读'}).click();}
async function finish(reader){
 await reader.page.getByRole('button',{name:'结束阅读',exact:true}).click();await reader.page.getByLabel('本次阅读笔记').fill('本次验收确认了共读连接、计时及结束记录。');await reader.page.getByRole('button',{name:'保存笔记并结束'}).click();
 await expect(reader.page.getByRole('heading',{name:'这一段时间，留下了。'})).toBeVisible({timeout:15000});await reader.page.getByRole('button',{name:'知道了'}).click();
 await expect(reader.page.getByRole('heading',{name:/独自阅读，\s*也有陪伴。/})).toBeVisible();
}
try{
 await mkdir('artifacts',{recursive:true});
 const health=await fetch(`${base}/api/healthz`);assert.equal(health.status,200);
 const ready=await fetch(`${base}/api/readyz`);assert.equal(ready.status,200);checks.push('health and configured readiness');
 const a=await createReader('A');checks.push('visitor A real Auth and profile bootstrap');
 await selectBook(a);await expect(a.page.getByRole('heading',{name:'窗边共读书房'})).toBeVisible({timeout:15000});
 await expect(a.page.getByText('正在阅读',{exact:true})).toBeVisible({timeout:10000});checks.push('visitor A seated');
 const b=await createReader('B');assert.notEqual(a.bootstrap.profile.id,b.bootstrap.profile.id);
 await selectBook(b);await expect(b.page.getByRole('heading',{name:'窗边共读书房'})).toBeVisible({timeout:15000});
 await expect(a.page.getByText(/2 人在这里/)).toBeVisible({timeout:10000});assert.notEqual(a.visit.seatNo,b.visit.seatNo);checks.push('two independent identities and private realtime join sync');
 await a.page.getByRole('button',{name:'休息一下'}).click();await expect(a.page.getByRole('button',{name:'继续阅读'})).toBeVisible();
 await expect.poll(async()=>(await rpc(a,'room_snapshot',{p_room_id:a.room.id})).visit.state,{timeout:5000}).toBe('resting');
 const before=(await rpc(a,'reading_summary')).totalSeconds;await new Promise(r=>setTimeout(r,1200));
 assert.equal((await rpc(a,'reading_summary')).totalSeconds,before);
 await a.page.getByRole('button',{name:'继续阅读'}).click();await expect(a.page.getByRole('button',{name:'休息一下'})).toBeVisible();
 checks.push('rest and resume do not credit resting interval');
 // This is one ordinary client heartbeat interval, not the two-hour load test.
 await expect.poll(async()=>Number((await rpc(a,'room_snapshot',{p_room_id:a.room.id})).visitSeconds),{timeout:25000,intervals:[2000]}).toBeGreaterThan(before+8);
 const snap=await rpc(a,'room_snapshot',{p_room_id:a.room.id});const sequence=snap.visit.seq;
 const retryArgs={p_visit_id:snap.visit.id,p_epoch:snap.visit.epoch,p_seq:sequence+1,p_action:'heartbeat',p_activity:false};
 const first=await rpc(a,'reading_command',retryArgs),repeat=await rpc(a,'reading_command',retryArgs);assert.equal(first.visitSeconds,repeat.visitSeconds);checks.push('real heartbeat accounting and duplicate sequence idempotency');
 // Resync the browser after the intentional RPC sequence probe.
 await a.page.reload({waitUntil:'networkidle'});await expect(a.page.getByRole('heading',{name:'窗边共读书房'})).toBeVisible({timeout:15000});checks.push('same-tab refresh resumes visit');
 await a.page.screenshot({path:'artifacts/hosted-two-readers.png',fullPage:true});
 await finish(b);await expect(a.page.getByText(/1 人在这里/)).toBeVisible({timeout:10000});checks.push('private realtime leave sync');
 await finish(a);const saved=await rpc(a,'reading_summary');assert.ok(saved.totalSeconds>=first.visitSeconds);
 report.confirmedSeconds=saved.totalSeconds;checks.push('exit saves record and summary');
 assert.deepEqual(report.pageErrors,[]);assert.deepEqual(report.rpcErrors,[]);report.passed=true;
 console.log(JSON.stringify(report,null,2));
}catch(e){report.failure=e.message;console.error(JSON.stringify(report,null,2));process.exitCode=1;
 for(const reader of readers){await reader.page.screenshot({path:`artifacts/hosted-failure-${reader.label}.png`,fullPage:true}).catch(()=>{});}
}finally{
 for(const reader of readers){if(!reader.token||!reader.room)continue;try{const snap=await rpc(reader,'room_snapshot',{p_room_id:reader.room.id});if(snap.visit)await rpc(reader,'finish_book_session',{p_visit_id:snap.visit.id,p_epoch:snap.visit.epoch,p_seq:snap.visit.seq+1,p_body:'验收结束：保存当前确认的阅读时间。',p_activity:false});}catch{/* Leases release uncertain visits; never delete project data. */}}
 for(const context of contexts)await context.close();await browser.close();await writeFile('artifacts/hosted-smoke-report.json',JSON.stringify(report,null,2));
}
