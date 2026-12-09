import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
const html=`<html><head><meta charset="UTF-8"><style>#host{width:1000px;margin:20px auto}.reader-page{background:#fffbed;overflow:hidden}</style></head><body><input type="file"><div id="host"></div><script type="module">
import {openReaderArchive} from '/src/lib/reader/archive.ts';import {createEpubEngine} from '/src/lib/reader/epub-engine.ts';
document.querySelector('input').onchange=async e=>{try{const archive=await openReaderArchive(e.target.files[0],new AbortController().signal),read=archive.read;archive.read=async path=>{if(path===window.failPath)throw Error('Injected read failure');return read(path);};window.engine=await createEpubEngine({host:document.querySelector('#host'),archive,settings:{fontSize:19,lineHeight:1.9,theme:'paper',animation:true},signal:new AbortController().signal,onPosition:p=>window.position=p,onError:e=>window.lastError=String(e),onDocument:()=>()=>{}});window.ready=true;}catch(e){window.failure=e.stack;}};
</script></body></html>`;
const fixture=await readerBrowser(html);
try{
 const {page}=fixture,short=i=>'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>短章'+i+'</title></head><body><p>第'+i+'章，自行编写的恢复测试正文。</p></body></html>',zip=await makeReaderZip(readerEntries(Object.fromEntries([0,1,2,3].map(i=>['EPUB/c'+i+'.xhtml',short(i)]))));
 await page.locator('input').setInputFiles({name:'recovery.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await page.waitForFunction(()=>window.ready||window.failure);assert.equal(await page.evaluate(()=>window.failure),undefined);
 const drag=async direction=>{const box=await page.locator('.reader-paper-stage').boundingBox();await page.mouse.move(box.x+(direction===1?box.width-8:8),box.y+box.height-10);await page.mouse.down();await page.mouse.move(box.x+(direction===1?60:box.width-60),box.y+box.height-80,{steps:20});await page.mouse.up();};
 await drag(-1);await page.waitForTimeout(900);const boundaryVisible=await page.locator('.reader-page[data-reader-slot="2"] iframe').isVisible();
 await page.evaluate(()=>window.engine.go('c1.xhtml'));const before=await page.evaluate(()=>window.engine.position().cfi);await page.evaluate(()=>window.failPath='EPUB/c3.xhtml');await drag(1);await page.waitForFunction(()=>window.lastError,{timeout:4000});
 const restored=(await page.evaluate(()=>window.engine.position().cfi))===before&&await page.locator('.reader-page[data-reader-slot="2"] iframe').isVisible();
 await page.evaluate(()=>window.failPath=null);const retry=await page.evaluate(()=>Promise.race([window.engine.turn(1).then(()=>window.engine.position().sectionHref==='c2.xhtml'),new Promise(resolve=>setTimeout(()=>resolve(false),2000))]));
 await page.evaluate(()=>window.engine.dispose());assert.deepEqual({boundaryVisible,restored,retry},{boundaryVisible:true,restored:true,retry:true},'Unavailable and failed native commits must recenter the readable window and allow another turn');
 console.log('PASS first-page drag boundary, failed upcoming-chapter rollback and successful retry without a pending turn promise.');
}finally{await fixture.close();}
