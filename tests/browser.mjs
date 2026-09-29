import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const readiness=await fetch(`${process.env.BASE_URL||'http://localhost:3100'}/api/readyz`).then(r=>r.json());
if(readiness.status!=='unconfigured')throw new Error('This suite requires a build without Supabase configuration. For a configured project use npm run test:hosted with HOSTED_SMOKE_CONFIRMED=yes.');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
 await mkdir('artifacts',{recursive:true});
 for(const viewport of [{width:1366,height:768},{width:1920,height:1080}]){
  const page=await browser.newPage({viewport});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.BASE_URL||'http://localhost:3100',{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:/独自阅读，\s*也有陪伴。/}).waitFor();
  await page.getByRole('button',{name:'进入公共书房'}).click();
  await page.getByText('阅读服务尚未连接').waitFor();
  await page.getByRole('button',{name:'知道了'}).click();
  await page.getByRole('button',{name:'开启环境音'}).click();
  await page.getByRole('button',{name:'关闭环境音'}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:`artifacts/home-${viewport.width}.png`,fullPage:true});
  assert.deepEqual(errors,[]);await page.close();
 }
 const fallback=await browser.newPage({viewport:{width:1366,height:768}});
 await fallback.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){if(String(type).includes('webgl'))return null;return original.call(this,type,...args);};});
 await fallback.goto(process.env.BASE_URL||'http://localhost:3100',{waitUntil:'networkidle'});
 await fallback.getByTestId('room-fallback').waitFor();
 await fallback.getByRole('button',{name:/空位/}).first().click();
 await fallback.getByText('阅读服务尚未连接').waitFor();
 await fallback.screenshot({path:'artifacts/fallback.png',fullPage:true});await fallback.close();
 const callback=await browser.newPage();await callback.goto(`${process.env.BASE_URL||'http://localhost:3100'}/auth/callback?code=invalid`,{waitUntil:'networkidle'});
 await callback.getByText('邮箱服务尚未配置。').waitFor();assert.equal(new URL(callback.url()).searchParams.has('auth_error'),false);await callback.close();
 console.log('PASS: desktop entry, unconfigured service, audio controls, layout, console and WebGL fallback');
} finally{await browser.close();}
