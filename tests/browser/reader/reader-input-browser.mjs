import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
const html=`<html><head><meta charset="UTF-8"><style>body{margin:0}#host{width:1000px;margin:20px auto}.reader-page{background:#fffbed;overflow:hidden}.reader-paper-stage{margin:auto}</style></head><body><input type="file"><div id="host"></div><script type="module">
import {openReaderArchive} from '/src/lib/reader/archive.ts';import {createEpubEngine} from '/src/lib/reader/epub-engine.ts';import {createReaderActivityScope} from '/src/lib/reader/reader-activity.ts';
window.inputs=0;const activity=createReaderActivityScope(()=>window.inputs++);window.enabled=true;
document.querySelector('input').onchange=async event=>{try{window.engine=await createEpubEngine({host:document.querySelector('#host'),archive:await openReaderArchive(event.target.files[0],new AbortController().signal),settings:{fontSize:19,lineHeight:1.9,theme:'paper',animation:false},signal:new AbortController().signal,onPosition:p=>window.position=p,canInteract:()=>window.enabled,onDocument:doc=>activity.registerDocument(doc)});await window.engine.go('c1.xhtml');window.ready=true;}catch(error){window.failure=error.stack;}};
</script></body></html>`;
const fixture=await readerBrowser(html);
try{
 const {page}=fixture,entries=readerEntries({'EPUB/diagram.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200"><rect width="360" height="200" fill="#d8dec0"/></svg>'});entries['EPUB/package.opf']=entries['EPUB/package.opf'].replace('</manifest>','<item id="diagram" href="diagram.svg" media-type="image/svg+xml"/></manifest>');entries['EPUB/c1.xhtml']=entries['EPUB/c1.xhtml'].replace('<body>','<body><img src="diagram.svg"/>');const zip=await makeReaderZip(entries);await page.locator('input').setInputFiles({name:'reader-input.epub',mimeType:'application/epub+zip',buffer:Buffer.from(await zip.arrayBuffer())});await page.waitForFunction(()=>window.ready||window.failure);assert.equal(await page.evaluate(()=>window.failure),undefined);
 const cfi=()=>page.evaluate(()=>window.engine.position().cfi),changed=async before=>page.waitForFunction(before=>window.engine.position().cfi!==before,before,{timeout:3500}),box=()=>page.locator('.reader-paper-stage').boundingBox();
 for(const mode of ['double','single']){
  await page.evaluate(mode=>window.engine.configure({fontSize:19,lineHeight:1.9,theme:'paper',animation:false,pageMode:mode}),mode);await page.evaluate(()=>window.engine.go('c1.xhtml'));
  let before=await cfi(),rect=await box();await page.mouse.click(rect.x+rect.width-70,rect.y+rect.height*.45);await changed(before);let next=await cfi();await page.mouse.click(rect.x+70,rect.y+rect.height*.45);await changed(next);assert.equal(await cfi(),before,mode+' left tap returns to previous page');
  rect=await box();await page.mouse.move(rect.x+rect.width-70,rect.y+rect.height*.55);await page.mouse.down();await page.mouse.move(rect.x+40,rect.y+rect.height*.52,{steps:20});await page.mouse.up();await changed(before);next=await cfi();
  await page.mouse.move(rect.x+70,rect.y+rect.height*.55);await page.mouse.down();await page.mouse.move(rect.x+rect.width-40,rect.y+rect.height*.52,{steps:20});await page.mouse.up();await changed(next);assert.equal(await cfi(),before,mode+' reverse edge drag restores page');
  await page.mouse.move(rect.x+rect.width-70,rect.y+rect.height*.55);await page.mouse.down();await page.mouse.move(rect.x+rect.width-160,rect.y+rect.height*.55,{steps:5});await page.evaluate(()=>window.enabled=false);await page.mouse.move(rect.x+40,rect.y+rect.height*.52,{steps:15});await page.mouse.up();await page.waitForTimeout(850);assert.equal(await cfi(),before,'Disabling interaction midway through a drag must cancel it');await page.evaluate(()=>window.enabled=true);
  const illustration=await page.locator('.reader-page iframe:visible').first().contentFrame().locator('img').boundingBox();assert.ok(illustration,'Fixture illustration must be visible');await page.mouse.move(illustration.x+illustration.width/2,illustration.y+illustration.height/2);await page.mouse.wheel(0,100);await changed(before);next=await cfi();await page.waitForTimeout(850);await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height*.4);await page.mouse.wheel(0,-100);await changed(next);assert.equal(await cfi(),before,'Wheel over an illustration must page normally');await page.waitForTimeout(850);
  const inputs=await page.evaluate(()=>window.inputs);await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height*.4);await page.mouse.wheel(0,100);await changed(before);next=await cfi();await page.mouse.wheel(0,80);await changed(next);const twice=await cfi();await page.mouse.wheel(0,-80);await changed(twice);assert.equal(await cfi(),next);assert.ok(await page.evaluate(()=>window.inputs)>inputs,'Trusted wheel input counts as reader activity');
  await page.mouse.wheel(0,-100);await changed(next);assert.equal(await cfi(),before,'Wheel up returns to previous page');await page.waitForTimeout(850);
  const frame=page.locator('.reader-page iframe:visible').first();await frame.evaluate(frame=>{frame.contentDocument.body.tabIndex=0;frame.contentDocument.body.focus();});await page.keyboard.press('ArrowDown');await changed(before);next=await cfi();await page.keyboard.press('ArrowUp');await changed(next);assert.equal(await cfi(),before,'Up and down keys page in the focused EPUB document');
  await page.evaluate(mode=>window.engine.configure({fontSize:19,lineHeight:1.9,theme:'paper',animation:true,pageMode:mode}),mode);
  await page.evaluate(()=>window.engine.go('c1.xhtml'));
  const start=await cfi();
  const burst=keys=>page.evaluate(keys=>{
   const doc=document.querySelector('.reader-page iframe').contentDocument;
   for(const key of keys)doc.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
  },keys);
  await burst(['ArrowRight']);
  await page.waitForTimeout(110);
  await page.evaluate(()=>{
   const doc=document.querySelector('.reader-page iframe').contentDocument;
   for(const key of ['ArrowRight','ArrowDown','PageDown'])doc.dispatchEvent(new KeyboardEvent('keydown',{key,repeat:true,bubbles:true}));
  });
  await burst(['ArrowRight','PageDown']);
  await page.waitForFunction(()=>window.position.pageIndex>=3,undefined,{timeout:4000});
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(()=>window.position.pageIndex),mode==='single'?3:6,'Only separate presses turn pages');
  await burst(['PageUp','ArrowLeft','ArrowLeft']);
  await page.waitForFunction(start=>window.position.cfi===start,start,{timeout:4000});
  await page.evaluate(mode=>window.engine.configure({fontSize:19,lineHeight:1.9,theme:'paper',animation:false,pageMode:mode}),mode);
  await page.evaluate(()=>window.engine.go('c1.xhtml'));
  await page.evaluate(()=>window.enabled=false);await page.mouse.move(rect.x+rect.width-70,rect.y+rect.height*.45);await page.mouse.click(rect.x+rect.width-70,rect.y+rect.height*.45);await page.mouse.wheel(0,100);await page.keyboard.press('ArrowDown');await page.waitForTimeout(400);assert.equal(await cfi(),before,'Open panels/confirmation disable all reading gestures');await page.evaluate(()=>window.enabled=true);
  await frame.evaluate(frame=>{const doc=frame.contentDocument,range=doc.createRange();range.selectNodeContents(doc.querySelector('p'));doc.getSelection().removeAllRanges();doc.getSelection().addRange(range);});await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height*.4);await page.mouse.wheel(0,100);await page.keyboard.press('ArrowDown');await page.waitForTimeout(250);assert.equal(await cfi(),before,'Text selection must keep wheel/arrow gestures from changing pages');await frame.evaluate(frame=>frame.contentDocument.getSelection().removeAllRanges());
 }
 await page.evaluate(()=>window.engine.dispose());assert.equal(await page.locator('#host iframe').count(),0);
 console.log('PASS left/right edge tap and drag, reverse paging, continuous wheel and keyboard paging/activity, up/down keys, single/double layout, selection/panel guards and disposal.');
}finally{await fixture.close();}
