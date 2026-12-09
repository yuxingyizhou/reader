import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
const html=`<html><head><meta charset="UTF-8"><script>window.resizeHandlers=new Set();const add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);window.addEventListener=(type,handler,options)=>{if(type==='resize')resizeHandlers.add(handler);return add(type,handler,options)};window.removeEventListener=(type,handler,options)=>{if(type==='resize')resizeHandlers.delete(handler);return remove(type,handler,options)};</script><style>#host{width:1000px;margin:20px auto}.reader-page{background:#fffbed;overflow:hidden}</style></head><body><input type="file"><div id="host"></div><script type="module">
import {openReaderArchive} from '/src/lib/reader/archive.ts';import {createEpubEngine} from '/src/lib/reader/epub-engine.ts';
document.querySelector('input').onchange=async e=>{try{window.engine=await createEpubEngine({host:document.querySelector('#host'),archive:await openReaderArchive(e.target.files[0],new AbortController().signal),settings:{fontSize:19,lineHeight:1.9,theme:'paper',animation:true},signal:new AbortController().signal,onPosition:p=>window.position=p,onDocument:()=>()=>{}});await window.engine.go('c1.xhtml');window.ready=true;}catch(e){window.failure=e.stack;}};
</script></body></html>`;
const fixture=await readerBrowser(html);
try{
 const {page}=fixture,zip=await makeReaderZip(readerEntries());await page.locator('input').setInputFiles({name:'reuse.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await page.waitForFunction(()=>window.ready||window.failure);assert.equal(await page.evaluate(()=>window.failure),undefined);
 const result=await page.evaluate(async()=>{
  const frame=[...document.querySelectorAll('.reader-page')][4].querySelector('iframe'),doc=frame.contentDocument;const start=performance.now();await window.engine.turn(1);
  return {connected:frame.isConnected,sameDocument:frame.contentDocument===doc,elapsed:performance.now()-start};
 });
 console.log(JSON.stringify(result));assert.ok(result.connected&&result.sameDocument,'Turning to the prepared next spread must keep its document alive, without emptying and reloading the pages');
 const listeners=await page.evaluate(async()=>{const initial=window.resizeHandlers.size;for(let i=0;i<8;i++){await window.engine.turn(i%2?-1:1);if(document.querySelectorAll('#host iframe').length>9)throw Error('Page cache exceeded its bound');}const after=window.resizeHandlers.size;window.engine.dispose();return {initial,after,disposed:window.resizeHandlers.size};});assert.equal(listeners.after,listeners.initial,'Repeated turns must not accumulate resize handlers');assert.equal(listeners.disposed,0,'Disposal removes the library resize handler');
 console.log('PASS prepared document reuse, repeated back/forward turns, bounded frames and resize-handler cleanup.');
}finally{await fixture.close();}
