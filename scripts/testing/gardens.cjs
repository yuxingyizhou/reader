const {buildSync}=require('esbuild'),{chromium}=require('@playwright/test'),fs=require('node:fs'),{pathToFileURL}=require('node:url')
const out='artifacts/gardens/'
fs.mkdirSync(out,{recursive:true})
const js=buildSync({stdin:{contents:"import {mount} from './src/components/room/immortals/view.js';window.viewer=mount(document.body,+document.body.dataset.seats)",resolveDir:process.cwd()},bundle:true,minify:true,write:false}).outputFiles[0].text
const license=fs.readFileSync('node_modules/three/LICENSE','utf8')
;(async()=>{
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
const report=[]
try{
for(const n of [1,2,6]){
const title={1:'云栖小筑',2:'听泉双阁',6:'云海藏书院'}[n]
const file=out+n+'.html'
fs.writeFileSync(file,'<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><!-- Three.js '+license+' --><body data-seats="'+n+'" style="margin:0;height:100dvh;overflow:hidden"><script>'+js.replace(/<\/script/gi,'<\\/script')+'</script></body></html>')
const page=await browser.newPage({viewport:{width:1200,height:920}})
const errors=[]
page.on('pageerror',e=>errors.push(e.message.slice(0,200)))
page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(-300))})
await page.goto(pathToFileURL(file).href)
await page.waitForTimeout(550)
const stats=await page.evaluate(async()=>{
 const {renderer,cam,seats}=window.viewer, gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
 const gpu=ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
 const start=performance.now(), first=renderer.info.render.frame
 while(performance.now()-start<3000)await new Promise(requestAnimationFrame)
 gl.finish()
 const elapsed=performance.now()-start,info=renderer.info.render
 return {gpu,seats:seats.length,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,dpr:devicePixelRatio,ms:Math.round(elapsed),frames:info.frame-first,fps:+((info.frame-first)*1000/elapsed).toFixed(1),calls:info.calls,triangles:info.triangles,x:cam.position.x}
})
for(const [name,args] of [['',[]],['-side',[1.02,.39,.86]],['-turn',[-.59,.48,.89]],['-desk',[.04,n===6?.55:.26,n===2?1.49:2.05,n===6?2.56:2.47]]]){
 await page.evaluate(a=>viewer.pose(...a),args)
 await page.waitForTimeout(240)
 await page.screenshot({path:out+n+name+'.png'})
}
if(process.argv.includes('--posters'))await require('sharp')(out+n+'.png').webp({quality:90}).toFile('public/images/rooms/garden-'+n+'.webp')
await page.mouse.move(400,400);await page.mouse.down();await page.mouse.move(510,378,{steps:3});await page.mouse.up()
await page.mouse.wheel(0,-150);await page.waitForTimeout(400)
const moved=await page.evaluate(()=>[viewer.cam.zoom,viewer.cam.position.x])
if(moved[0]<=(n===2?1.49:2.05)||Math.abs(moved[1])<2||stats.seats!==n||errors.length)throw Error(JSON.stringify({errors,moved,stats}))
console.log(n,stats.fps,stats.calls,stats.triangles)
report.push({title,...stats,moved})
fs.writeFileSync(out+'report.json',JSON.stringify(report,null,2))
await page.close()
}
}finally{await browser.close()}
})()
