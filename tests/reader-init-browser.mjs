import assert from 'node:assert/strict';
import {readerBrowser} from './helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from './helpers/reader-fixtures.mjs';
const fixture=await readerBrowser(`<html><body><input type="file"><div id="host" style="width:1000px"></div><script type="module">
import {openReaderArchive} from '/src/lib/reader/archive.ts';import {createEpubEngine} from '/src/lib/reader/epub-engine.ts';import {defaultReaderSettings} from '/src/lib/reader/types.ts';
document.querySelector('input').onchange=async e=>{window.result='loading';const c=new AbortController();window.cancel=()=>c.abort();try{const a=await openReaderArchive(e.target.files[0],c.signal);if(e.target.files[0].name==='cancel-ready.epub'){let navReads=0;const original=a.read;a.read=async path=>{if(path.endsWith('nav.xhtml')&&++navReads===2){setTimeout(()=>c.abort(),5);await new Promise(r=>setTimeout(r,30));}return original(path);};}const engine=await createEpubEngine({host:document.querySelector('#host'),archive:a,settings:defaultReaderSettings,signal:c.signal,onPosition(){},onDocument:()=>()=>{}});engine.dispose();window.result='opened';}catch(error){window.result=error.name+':'+(error.code||error.message);}};window.loaded=true;
</script></body></html>`);
try{
 const {page}=fixture;await page.waitForFunction(()=>window.loaded);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const mode of ['missing','malformed','cancel','cancel-ready']){
  const entries=readerEntries();if(mode==='missing')delete entries['EPUB/nav.xhtml'];if(mode==='malformed')entries['EPUB/nav.xhtml']='<html><broken>';
  const blob=await makeReaderZip(entries);await page.locator('input').setInputFiles({name:mode+'.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await blob.arrayBuffer())});
  if(mode==='cancel')await page.evaluate(()=>window.cancel());await page.waitForTimeout(1600);
  const result=await page.evaluate(()=>window.result);assert.notEqual(result,'loading',mode+' must settle instead of hanging');assert.notEqual(result,'opened',mode+' must reject');
  assert.equal(await page.locator('#host iframe').count(),0,'Failed/cancelled initialization removes frames');
 }
 assert.deepEqual(errors,[]);console.log('PASS missing/malformed navigation and cancelled initialization fail promptly without retained frames or unhandled rejections.');
}finally{await fixture.close();}
