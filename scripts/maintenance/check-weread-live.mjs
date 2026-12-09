// Read-only check. Personal key arrives on stdin and is never saved or printed.
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
let key;
if(process.stdin.isTTY){process.stdin.setRawMode(true);process.stdin.resume();key=await new Promise(resolve=>{let buffer='';const receive=chunk=>{buffer+=chunk.toString();if(/[\r\n]/.test(buffer)){process.stdin.off('data',receive);resolve(buffer.split(/[\r\n]/)[0]);}};process.stdin.on('data',receive);});process.stdin.setRawMode(false);process.stdin.pause();}
else{const input=createInterface({input:process.stdin,terminal:false});key=await new Promise(resolve=>input.once('line',resolve));input.close();}
try{
 const bundled=await build({entryPoints:['src/lib/weread/client.ts'],bundle:true,write:false,format:'esm',platform:'node'});
 const {loadWereadPreview}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
 const preview=await loadWereadPreview(String(key).trim(),{fetcher:async(url,options)=>{const response=await fetch(url,options);if(JSON.parse(options.body).api_name==='/shelf/sync'&&response.ok){const data=await response.clone().json();console.log(JSON.stringify({upstreamCovers:data.books?.filter(b=>!!b.cover).length,coverFormats:[...new Set((data.books||[]).filter(b=>b.cover).map(b=>{try{const u=new URL(b.cover);return u.protocol+'//'+u.hostname;}catch{return 'invalid-url';}}))]}));}return response;},signal:AbortSignal.timeout(25000)});
 console.log(JSON.stringify({ok:true,ebooks:preview.total,invalid:preview.invalid,covers:preview.items.filter(b=>!!b.coverUrl).length,coverHosts:[...new Set(preview.items.filter(b=>b.coverUrl).map(b=>new URL(b.coverUrl).hostname))],detected:preview.detected,warnings:preview.warnings}));
}catch(e){const allowed=['KEY_REJECTED','UPSTREAM_RATE_LIMITED','UPGRADE_REQUIRED','UPSTREAM_TIMEOUT','UPSTREAM_INVALID','RESPONSE_TOO_LARGE'];console.log(JSON.stringify({ok:false,code:allowed.find(c=>e instanceof Error&&e.message===c)||'NETWORK_UNAVAILABLE'}));process.exitCode=1;}
finally{key=null;}
