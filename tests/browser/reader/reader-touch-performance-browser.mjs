import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
const fixture=await readerBrowser(`<html><head><meta charset="UTF-8"><style>body{margin:0}#host{width:calc(100vw - 40px);margin:20px auto;--reader-height:780}</style></head><body><input type="file"><div id="host" class="paper-book-host"></div><script type="module">
import '/src/styles/reader.css';import {openReaderArchive} from '/src/lib/reader/archive.ts';import {createEpubEngine} from '/src/lib/reader/epub-engine.ts';
document.querySelector('input').onchange=async e=>{try{window.engine=await createEpubEngine({host:document.querySelector('#host'),archive:await openReaderArchive(e.target.files[0],new AbortController().signal),settings:{fontSize:19,lineHeight:1.9,theme:'paper',animation:true},signal:new AbortController().signal,onPosition:p=>window.position=p,onDocument:()=>()=>{}});await engine.go('c1.xhtml');window.ready=true}catch(e){window.failure=e.stack}};
</script></body></html>`);
try{
 const zip=await makeReaderZip(readerEntries()),results=[];
 for(const touch of [false,true]){
  const page=await fixture.browser.newPage({viewport:{width:1400,height:1000},deviceScaleFactor:2,hasTouch:touch});await page.goto(fixture.base+'/reader-fixture');
  await page.locator('input').setInputFiles({name:'performance.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await page.waitForFunction(()=>window.ready||window.failure);assert.equal(await page.evaluate(()=>window.failure),undefined);
  assert.equal(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches),touch);
  const client=await page.context().newCDPSession(page);await client.send('Emulation.setCPUThrottlingRate',{rate:4});await client.send('Performance.enable');
  for(let trial=0;trial<3;trial++){
   await page.evaluate(()=>engine.go('c1.xhtml'));const metrics=(await client.send('Performance.getMetrics')).metrics;
   const value=await page.evaluate(async()=>{const before=engine.position().cfi,stage=document.querySelector('.reader-paper-stage');let mutations=0;const observer=new MutationObserver(items=>mutations+=items.length);observer.observe(stage,{subtree:true,attributes:true,attributeFilter:['style']});const start=performance.now();await engine.turn(1);observer.disconnect();return {elapsed:performance.now()-start,mutations,turned:engine.position().cfi!==before,frames:document.querySelectorAll('iframe').length};});
   const after=(await client.send('Performance.getMetrics')).metrics;results.push({touch,trial,...value,taskMs:1000*((after.find(m=>m.name==='TaskDuration')?.value||0)-(metrics.find(m=>m.name==='TaskDuration')?.value||0))});assert.ok(value.turned);assert.ok(value.frames<=9);
  }
  await page.close();
 }
 await writeFile('artifacts/reader-touch-performance.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
 const median=values=>values.sort((a,b)=>a-b)[1],desktop=results.filter(r=>!r.touch),tablet=results.filter(r=>r.touch);
 assert.ok(median(tablet.map(r=>r.elapsed))<median(desktop.map(r=>r.elapsed))*.85,'Touch turns should complete noticeably sooner while desktop curl behavior stays unchanged');
 assert.ok(median(tablet.map(r=>r.mutations))<median(desktop.map(r=>r.mutations))*.8,'Touch rendering should avoid redundant high-refresh style updates');
 console.log('PASS relative touch-turn latency and style-update budgets with retained pagination and bounded frames. Simulated CPU load, not an Android hardware benchmark.');
}finally{await fixture.close();}
