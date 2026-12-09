import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
const html=`<html><head><meta charset="UTF-8"><style>body{background:#f6f3eb}#host{width:1000px;margin:24px auto}.reader-page{background:#fffbed;overflow:hidden}</style></head><body><input type="file"><div id="host"></div><script type="module">
import {openReaderArchive} from '/src/lib/reader/archive.ts';import {createEpubEngine} from '/src/lib/reader/epub-engine.ts';
document.querySelector('input').onchange=async e=>{try{window.engine=await createEpubEngine({host:document.querySelector('#host'),archive:await openReaderArchive(e.target.files[0],new AbortController().signal),settings:{fontSize:19,lineHeight:1.9,theme:'paper',animation:true},signal:new AbortController().signal,onPosition:p=>window.position=p,onDocument:()=>()=>{}});await window.engine.go('c1.xhtml');window.ready=true;}catch(e){window.failure=e.stack;}};
</script></body></html>`;
const fixture=await readerBrowser(html);
try{
 const {page}=fixture;await page.emulateMedia({reducedMotion:process.env.READER_MOTION_MODE||'reduce'});
 const zip=await makeReaderZip(readerEntries());await page.locator('input').setInputFiles({name:'motion.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});
 await page.waitForFunction(()=>window.ready||window.failure);assert.equal(await page.evaluate(()=>window.failure),undefined);
 const original=await page.evaluate(()=>window.engine.position().cfi);
 await page.evaluate(()=>{window.turnFinished=false;window.startedAt=performance.now();window.turning=window.engine.turn(1).then(()=>{window.turnElapsed=performance.now()-window.startedAt;window.turnFinished=true;});});
 await page.waitForTimeout(150);
 assert.equal(await page.evaluate(()=>window.turnFinished),false,'Explicitly enabled page animation must remain visibly in progress even when the OS requests reduced motion');
 await page.screenshot({path:'artifacts/reader-motion-midturn.png'});
 await page.waitForFunction(()=>window.turnFinished,{timeout:4000});
 assert.ok(await page.evaluate(()=>window.turnElapsed>=450),'A full button page turn lasts long enough to see the fold');
 assert.notEqual(await page.evaluate(()=>window.engine.position().cfi),original);
 await page.evaluate(()=>window.engine.configure({fontSize:19,lineHeight:1.9,theme:'paper',animation:false}));
 const immediate=await page.evaluate(async()=>{const start=performance.now();await window.engine.turn(-1);return performance.now()-start;});assert.ok(immediate<400,'User can still turn off motion');
 await page.evaluate(()=>window.engine.dispose());
 console.log('PASS explicit animated turn with reduced-motion OS setting, visible duration and user-disabled instant paging.');
}finally{await fixture.close();}
