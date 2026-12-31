import assert from 'node:assert/strict';

// Run in a Chrome Playwright context with a public shelf already open.
export async function checkAtlas(page,shot){
 const wait=ms=>page.waitForTimeout(ms);
 const pin=name=>page.locator('[data-island]').filter({hasText:name});
 const button=name=>page.getByRole('button',{name,exact:true});
 const guide=page.getByRole('complementary',{name:'藏书图鉴'});
 const canvas=page.locator('canvas');
 const counts=await page.locator('[data-island]').evaluateAll(nodes=>nodes.map(el=>[el.querySelector('strong').textContent,parseInt(el.querySelector('span').textContent)]));
 const checkPins=async()=>{
  const rects=await page.locator('[data-island]').evaluateAll(els=>els.filter(e=>getComputedStyle(e).visibility==='visible').map(e=>e.getBoundingClientRect().toJSON()));
  assert.equal(rects.length,counts.length);
  rects.forEach((a,i)=>rects.slice(i+1).forEach(b=>assert.ok(a.bottom<=b.top||a.top>=b.bottom||a.right<=b.left||a.left>=b.right)));
 };
 await canvas.evaluate(el=>{window.originalCanvas=el});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Performance.enable');
 const trace=[],threads=new Set();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 cdp.on('Tracing.dataCollected',({value})=>{for(const e of value){if(e.name==='thread_name'&&e.args.name==='CrRendererMain')threads.add(e.tid);if(e.name==='RunTask')trace.push(e)}});
 async function profile(name,action){
  trace.length=0;
  await cdp.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline',transferMode:'ReportEvents'});
  await action();
  const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
  await cdp.send('Tracing.end');await done;
  const tasks=trace.filter(e=>threads.has(e.tid)).map(e=>e.dur/1000).filter(Number.isFinite);
  assert.ok(tasks.length);
  console.log(name,'main thread tasks >=50ms',tasks.filter(n=>n>=50).length,'max ms',Math.max(...tasks));
 }
 await shot('1440');await checkPins();
 await profile('focus',async()=>{await pin('文学').click();await wait(1850)});
 await shot('focus');
 const cover=guide.locator('img').first();
 const actual=await cover.count()?await cover.evaluate(img=>img.complete&&img.naturalWidth>0&&getComputedStyle(img).objectFit==='contain'):await guide.locator('strong').first().isVisible();
 assert.ok(actual);
 const input=guide.getByRole('searchbox');
 const list=guide.locator('button:has(strong)').first().locator('..');
 await input.fill('missing-test-xyz');await guide.getByText('没有符合条件的藏书。',{exact:false}).waitFor();
 assert.equal(await guide.getByLabel('分类',{exact:true}).inputValue(),'');
 assert.deepEqual(await page.locator('[data-island] span').evaluateAll(nodes=>nodes.map(n=>parseInt(n.textContent))),counts.map(([,n])=>n));
 await page.getByRole('navigation',{name:'群岛导航'}).getByRole('button',{name:'文学',exact:true}).click();
 assert.equal(await input.inputValue(),'');
 await guide.getByLabel('书籍排序').selectOption('title');
 await profile('scroll',async()=>{
  await list.hover();for(let i=0;i<6;i++){await page.mouse.wheel(0,185);await wait(130)}
 });
 const offset=await list.evaluate(e=>e.scrollTop);
 if(await list.evaluate(e=>e.scrollHeight>e.clientHeight))assert.ok(offset>0);
 const visible=await list.evaluate(e=>Array.from(e.children).findIndex(b=>b.getBoundingClientRect().top>e.getBoundingClientRect().top+5));
 await list.locator(':scope > button').nth(Math.max(0,visible)).click();await wait(350);await shot('detail');
 await button('返回图鉴').click();await wait(120);
 assert.equal(await list.evaluate(e=>e.scrollTop),offset);
 assert.equal(await guide.getByLabel('书籍排序').inputValue(),'title');
 await input.fill('书');await button('全部藏书').click();await wait(300);assert.equal(await page.getByRole('searchbox').inputValue(),'书');await page.getByRole('searchbox').fill('');await wait(700);await shot('catalog');
 await button('探索地图').click();await wait(400);
 assert.ok(await canvas.evaluate(el=>el===window.originalCanvas));
 await button('复位').click();await wait(1800);
 await page.setViewportSize({width:1920,height:1080});await wait(850);await checkPins();await shot('1920');
 for(const [name,n] of counts){
  console.log(name,n);await pin(name).click();await wait(1400);
  assert.equal(await guide.locator('h1').textContent(),name);
  assert.equal(await list.locator(':scope > button').count(),n);
  await shot(name);await button('复位').click();await wait(1400);
 }
 assert.deepEqual(errors,[]);
 console.log('counts',counts,'same canvas',await canvas.evaluate(el=>el===window.originalCanvas));
 await page.setViewportSize({width:390,height:844});await wait(1400);await shot('390');await checkPins();
 await pin('文学').click();await wait(1500);await shot('mobile-list');
 await list.evaluate(e=>e.scrollTop=300);assert.equal(await list.evaluate(e=>e.scrollTop),await list.evaluate(e=>Math.min(300,e.scrollHeight-e.clientHeight)));
 await guide.locator('button[aria-expanded=true]:visible').click();await wait(250);await shot('mobile-focus');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 assert.ok(await canvas.evaluate(el=>el===window.originalCanvas));
 console.log('atlas checks passed');
}
