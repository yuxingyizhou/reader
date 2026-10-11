// Read-only browser fixture: intercepts every Supabase request, never calls production.
import {chromium, expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const base=process.env.BASE_URL||'http://localhost:3120';
const supabase=process.env.NEXT_PUBLIC_SUPABASE_URL||'https://jciumvnpumifyxqqyddg.supabase.co';
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const ctx=await browser.newContext();
const a='10000000-0000-4000-8000-000000000001', b='10000000-0000-4000-8000-000000000002';
const book={id:'30000000-0000-4000-8000-000000000001',title:'Review book',author:'Author'};
const user=id=>({id,aud:'authenticated',role:'authenticated',email:id===b?'b@example.com':'',email_confirmed_at:id===b?new Date().toISOString():undefined,is_anonymous:id===a,app_metadata:{provider:id===a?'anonymous':'email',providers:[id===a?'anonymous':'email']},user_metadata:{},identities:[],created_at:new Date().toISOString()});
const token=id=>Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated',aud:'authenticated',is_anonymous:id===a})).toString('base64url')+'.fixture';
const session=id=>({access_token:token(id),refresh_token:'fixture-'+id,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:user(id)});
const rpcCalls=[],errors=[];let delayBootstrap=false,releaseBootstrap,notifyBootstrap;const bootstrapGate=new Promise(r=>releaseBootstrap=r),bootstrapStarted=new Promise(r=>notifyBootstrap=r);
const fixtureRoute=async route=>{
 const url=new URL(route.request().url());let uid=a;
 try{uid=JSON.parse(Buffer.from((route.request().headers().authorization||'').split(' ')[1].split('.')[1],'base64url').toString()).sub;}catch{}
 let result={};
 if(url.pathname==='/auth/v1/signup')result=session(a);
 else if(url.pathname==='/auth/v1/token')result=session(b);
 else if(url.pathname==='/auth/v1/user')result=user(uid);
 else if(url.pathname.endsWith('/bootstrap_profile')){if(delayBootstrap&&uid===a){notifyBootstrap();await bootstrapGate;}result={profile:{id:uid,nickname:'Reader',avatar:'fox',totalSeconds:0},soloRoomId:'40000000-0000-4000-8000-000000000001'};}
 else if(url.pathname.endsWith('/catalog_books'))result=[book];
 else if(url.pathname.endsWith('/discussion_list'))result={posts:[],usage:{summaries:0,reflection:false}};
 else if(url.pathname.endsWith('/reading_summary'))result={totalSeconds:0,todaySeconds:0,days:[]};
 else if(url.pathname.endsWith('/shelf_reading_context'))result=null;
 else if(url.pathname.endsWith('/my_personal_shelf'))result={items:[{id:uid,title:uid===a?'A private bookshelf':'B private bookshelf',author:'Author',isbn:null,coverUrl:null,intro:null,sourceUrl:null,bookId:null,status:'want',addedAt:new Date().toISOString(),lastReadAt:null,seconds:0,amberCreatedAt:null,source:'manual'}],total:1,page:1,pages:1,pageSize:24,counts:{all:1,want:1,reading:0,read:0}};
 else if(url.pathname.includes('/rpc/'))result=[];
 if(url.pathname.includes('/rpc/'))rpcCalls.push({name:url.pathname.split('/').pop(),uid});
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
};
await ctx.route(supabase+'/**',fixtureRoute);
try{
 const discussion=await ctx.newPage();discussion.on('pageerror',e=>errors.push(e.message));
 await discussion.goto(base+'/discussion');
 await discussion.getByRole('button').filter({hasText:'Review book'}).click();
 await discussion.getByLabel('阅读简介').fill('Unpublished A introduction');
 await discussion.getByLabel('匿名阅读总结').fill('Unpublished A draft');
 const shelf=await ctx.newPage();shelf.on('pageerror',e=>errors.push(e.message));await shelf.goto(base+'/bookshelf');await expect(shelf.locator('.shelf-book')).toContainText('A private bookshelf');await shelf.getByRole('button',{name:'添加 / 导入书籍'}).click();await shelf.getByRole('button',{name:'微信读书',exact:true}).click();await shelf.getByLabel('个人 API Key').fill('wrk-private-account-A-fixture');
 const root=await ctx.newPage();root.on('pageerror',e=>errors.push(e.message));
 await root.goto(base);await root.getByRole('button',{name:'登录 / 注册'}).click();
 await root.getByLabel('邮箱',{exact:true}).fill('b@example.com');
 await root.getByLabel('密码',{exact:true}).fill('testpassword');
 await root.getByRole('button',{name:'登录',exact:true}).click();
 await expect(root.locator('.account-button')).toContainText('我的账户');
 await discussion.bringToFront();
 await discussion.getByRole('button').filter({hasText:'Review book'}).click();
 const draft=await discussion.getByLabel('匿名阅读总结').inputValue();
 await expect(discussion.getByLabel('匿名阅读总结')).toHaveValue('');
 await expect(discussion.getByLabel('阅读简介')).toHaveValue('');
 await shelf.bringToFront();await expect(shelf.getByRole('dialog')).toHaveCount(0);await expect(shelf.locator('.shelf-book')).toContainText('B private bookshelf');await expect(shelf.locator('.shelf-site')).not.toContainText('A private bookshelf');await shelf.getByRole('button',{name:'添加 / 导入书籍'}).click();await shelf.getByRole('button',{name:'微信读书',exact:true}).click();await expect(shelf.getByLabel('个人 API Key')).toHaveValue('');assert.equal(await shelf.evaluate(()=>JSON.stringify([location.href,localStorage,sessionStorage]).includes('wrk-private-account-A-fixture')),false);
 delayBootstrap=true;const race=await browser.newContext();await race.route(supabase+'/**',fixtureRoute);const pending=await race.newPage();pending.on('pageerror',e=>errors.push(e.message));await pending.goto(base+'/bookshelf',{waitUntil:'domcontentloaded'});await bootstrapStarted;const login=await race.newPage();login.on('pageerror',e=>errors.push(e.message));await login.goto(base);await login.getByRole('button',{name:'登录 / 注册'}).click();await login.getByLabel('邮箱',{exact:true}).fill('b@example.com');await login.getByLabel('密码',{exact:true}).fill('testpassword');await login.getByRole('button',{name:'登录',exact:true}).click();await expect(pending.locator('.shelf-book')).toContainText('B private bookshelf');releaseBootstrap();await pending.getByRole('button',{name:'添加 / 导入书籍'}).click();await expect(pending.getByRole('dialog',{name:'添加与导入书籍'})).toBeVisible();await pending.getByRole('button',{name:'微信读书',exact:true}).click();await expect(pending.getByText('请先登录正式账户，再导入微信书架。')).toHaveCount(0);await race.close();
 assert.deepEqual(errors,[]);
 const report={fixture:true,base,draftShownToB:draft,bootstrapUsers:rpcCalls.filter(x=>x.name==='bootstrap_profile').map(x=>x.uid),errors,passed:true};
 await mkdir('artifacts',{recursive:true});await writeFile('artifacts/v2-account-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser.close();}
