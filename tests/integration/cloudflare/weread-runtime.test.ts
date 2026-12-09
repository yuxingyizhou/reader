import {it,expect} from 'vitest';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
it('previews inside the actual workerd runtime with supported redirect options',async()=>{
 const modulePath=resolve('src/lib/weread/client.ts').replaceAll('\\','/');
 const built=await build({stdin:{contents:`import {loadWereadPreview} from ${JSON.stringify(modulePath)};
 export default {async fetch(){try{const preview=await loadWereadPreview('wrk-fixture-only',{signal:new AbortController().signal,fetcher:async(url,init)=>{const request=new Request(url,init);if(request.redirect!=='manual')throw Error('UNSAFE_REDIRECT');return Response.json({books:[{bookId:'1',title:'真实书',author:'作者',cover:'https://res.weread.qq.com/wrepub/cover/example',finishReading:1}],albums:[]});}});return Response.json({total:preview.total,covers:preview.items.filter(b=>b.coverUrl).length});}catch(e){return Response.json({error:e.message},{status:502});}}};`,resolveDir:process.cwd()},bundle:true,write:false,platform:'neutral',format:'esm'});
 const mf=new Miniflare(convertV4MiniflareOptions({name:'weread-runtime-test',modules:true,script:built.outputFiles[0].text,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat']}));
 try{const r=await mf.dispatchFetch('http://localhost');expect(r.status,await r.clone().text()).toBe(200);expect(await r.json()).toEqual({total:1,covers:1});}finally{await mf.dispose();}
});
