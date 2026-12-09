import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocalCloudflare} from '../../helpers/cloudflare-local.mjs';
const s=await startLocalCloudflare(),browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),headers={origin:s.base};
 await ctx.request.post(s.base+'/api/auth/sign-in/anonymous',{headers,data:{}});
 const call=async(context,method,args={})=>{const r=await context.request.post(s.base+'/api/rpc',{headers,data:{method,args}});assert.equal(r.status(),200,await r.text());return(await r.json()).data;},rpc=(method,args)=>call(ctx,method,args);
 const owner=await rpc('bootstrap_profile'),room=await rpc('create_room',{p_name:'邀请恢复双人房',p_visibility:'invite',p_capacity:2}),token=await rpc('rotate_invite',{p_room_id:room.id}),book=await rpc('add_book',{p_title:'邀请恢复验证书',p_author:'本地测试'});
 await ctx.addInitScript(()=>localStorage.setItem('reading-low-power','true'));const page=await ctx.newPage(),link=s.base+'/?room='+room.id+'&invite='+token;
 await page.goto(link);await page.getByRole('button',{name:new RegExp(book.title+'，')}).click();await page.getByRole('button',{name:'打开电子书',exact:true}).waitFor();const before=await rpc('shelf_reading_context');
 const other=await browser.newContext();await other.request.post(s.base+'/api/auth/sign-in/anonymous',{headers,data:{}});await call(other,'bootstrap_profile');await call(other,'join_book_session',{p_room_id:room.id,p_invite:token,p_book_id:book.id,p_client_id:'isolated-second-reader'});
 await page.reload();await page.getByRole('button',{name:'打开电子书',exact:true}).waitFor({timeout:7000});assert.deepEqual(await rpc('shelf_reading_context'),before,'Invitation reload must resume the same visit even when both seats are occupied');assert.equal((await rpc('book_room_snapshot',{p_room_id:room.id})).room.occupied,2);
 // A different invitation in this same tab must retain the old visit until explicit end.
 const target=await call(other,'create_room',{p_name:'需要确认的六人房',p_visibility:'invite',p_capacity:6}),nextToken=await call(other,'rotate_invite',{p_room_id:target.id});
 await page.goto(s.base+'/?room='+target.id+'&invite='+nextToken);await page.getByRole('button',{name:'结束当前阅读并换房',exact:true}).waitFor({timeout:7000});assert.deepEqual(await rpc('shelf_reading_context'),before);
 await page.getByRole('button',{name:'结束当前阅读并换房',exact:true}).click();await page.getByRole('button',{name:'返回阅读',exact:true}).click();await page.getByRole('button',{name:'打开电子书',exact:true}).waitFor();assert.deepEqual(await rpc('shelf_reading_context'),before);
 assert.equal((await rpc('bootstrap_profile')).profile.id,owner.profile.id);await other.close();console.log('PASS full invitation reload resumes own visit; another invitation preserves the existing visit and requires cancellable explicit room switch.');
}finally{await browser.close();await s.stop();}
