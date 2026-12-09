import assert from 'node:assert/strict';
import {readerBrowser} from '../../helpers/reader-browser.mjs';
const fixture=await readerBrowser('<html><body><script type="module">import {sanitizeReaderHtml} from "/src/lib/reader/sanitize.ts";window.clean=sanitizeReaderHtml;</script></body></html>');
try{
 const {page}=fixture;await page.waitForFunction(()=>window.clean);
 for(const head of ['<title/>','<title></title><style/>']){
  const result=await page.evaluate(async head=>{
   const source='<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head>'+head+'</head><body><div id="chapter3_0001.xhtml"><p>本页应当正常显示正文，不出现源码。</p></div></body></html>';
   const html=await window.clean(source,'EPUB/chapter.xhtml',{url:async()=>'',dispose(){}}),frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-same-origin');frame.srcdoc=html;const loaded=new Promise(resolve=>frame.onload=resolve);document.body.append(frame);await loaded;
   const result={text:frame.contentDocument.body.textContent,title:frame.contentDocument.title};frame.remove();return result;
  },head);
  assert.ok(result.text.includes('本页应当正常显示正文，不出现源码。'),'Self-closing XHTML head elements must not swallow the body: '+JSON.stringify(result));
  assert.ok(!result.title.includes('</head>'),'Book source must not become the displayed chapter title');
 }
 const requests=[];await page.route('https://evil.invalid/**',route=>{requests.push(route.request().url());return route.abort();});
 const safe=await page.evaluate(async()=>{const source='<html xmlns="http://www.w3.org/1999/xhtml"><head><title/></head><body onload="parent.pwned=1"><script>parent.pwned=1</script><img src="https://evil.invalid/image" onerror="parent.pwned=1"/><p>仍然保留正文</p></body></html>';const html=await window.clean(source,'EPUB/chapter.xhtml',{url:async()=>'',dispose(){}});return {html,pwned:window.pwned||false};});
 await page.waitForTimeout(100);assert.equal(safe.pwned,false);assert.doesNotMatch(safe.html,/<script|onload=|onerror=|evil\.invalid/i);assert.deepEqual(requests,[],'XML normalization must remain inert and not request external images');
 console.log('PASS self-closing XHTML title/style preserve readable body and never expose source as the chapter label.');
}finally{await fixture.close();}
