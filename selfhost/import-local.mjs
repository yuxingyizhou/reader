import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
await build({stdin:{contents:"export * from './src/lib/weread/client.ts';export * from './src/lib/bookshelf/files.ts';export * from './src/lib/bookshelf/import-runner.ts'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:'selfhost/sample/wr.mjs'})
const {loadWereadPreview,loadWereadProgress,parseShelfFile,runShelfImport}=await import('./sample/wr.mjs')
const {email,password}=JSON.parse(readFileSync('selfhost/sample/test.json')).logins[0]
const origin='http://localhost:17840'
let cookie=''
async function call(path,data){
 const r=await fetch(origin+'/api/'+path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(data),redirect:'error'})
 if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')
 const result=await r.json()
 if(!r.ok)throw Error('HTTP '+r.status+' '+result.error?.code)
 return path==='rpc'?result.data:result
}
const rpc=(method,args)=>call('rpc',{method,args})
await call('auth/sign-in/email',{email,password})
const [csv,opml]=process.argv.slice(2)
const apply=process.argv.includes('--apply')
const key=process.argv.includes('--weread')?readFileSync(0,'utf8').trim():null
const transport={signal:AbortSignal.timeout(24000),fetcher:async(u,init)=>{
 if(u!=='https://i.weread.qq.com/api/agent/gateway')throw Error('Unexpected destination')
 return fetch(u,init)
}}
const p=key?await loadWereadPreview(key,transport):parseShelfFile(readFileSync(csv,'utf8'),'csv')
console.log('preview',p.total,p.invalid,[...new Set(p.items.flatMap(i=>i.issues))])
const rows=[]
const distinct=new Set()
if(!key){
 const seen=new Set()
 for(const c of p.items){
  if(seen.has(c.externalId)){
   const {rowId,...fields}=c
   c.externalId='csv:'+ (await import('node:crypto')).createHash('sha256').update(JSON.stringify(fields)).digest('hex')
   distinct.add(c.rowId)
  }
  seen.add(c.externalId)
 }
}
for(let i=0;i<p.items.length;i+=40){
 const batch=p.items.slice(i,i+40)
 const m=await rpc('preview_shelf_import',{p_rows:batch})
 for(const candidate of batch){
  const match=m.find(x=>x.rowId===candidate.rowId)
  if(match&&!match.duplicateId&&(!match.candidates.length||distinct.has(candidate.rowId))&&!candidate.issues.length)rows.push({candidate,choice:{action:'new',rowId:candidate.rowId,status:candidate.status||'want',targetId:null}})
 }
}
console.log('New',rows.length,'unknown status',rows.filter(r=>!r.candidate.status).length)


if(apply){
 if(key){
  const missing=rows.filter(r=>!r.candidate.status)
  for(let i=0;i<missing.length;i+=20){
   const group=missing.slice(i,i+20)
   const result=await loadWereadProgress(key,group.map(r=>r.candidate.externalId),{...transport,signal:AbortSignal.timeout(25000)})
   for(const item of result.items){
    const r=group.find(x=>x.candidate.externalId===item.externalId)
    r.choice.status=r.candidate.status=item.status
    r.candidate.externalProgress=item.progress
   }
  }
 }
 const chosen=rows.filter(r=>r.candidate.status)
 console.log('with status',chosen.length)
 const {added,skipped,completed,total}=await runShelfImport(chosen,null,async (p_request_id,p_rows)=>{
  try{return await rpc('import_shelf_batch',{p_request_id,p_rows})}catch(e){console.log(e.message);throw e}
 },new AbortController().signal,()=>{})
 console.log({added,skipped,completed,total})
 if(!key&&opml){
  const out=await call('library/rss/opml',{opml:readFileSync(opml,'utf8'),keepGroups:true})
  console.log('OPML',Object.fromEntries(Object.entries(out).filter(([k,v])=>typeof v==='number')))
 }
 if(completed!==total)process.exitCode=1
}
