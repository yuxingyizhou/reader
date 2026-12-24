import {dailyCleanup} from './rss-cleanup.mjs'
import {compactBatch,collectBodies,compactSnapshots} from './rss-storage.mjs'
import {pool,transaction} from './db.mjs'
import {runFeishuDaily} from '../src/server/cloudflare/library/rss/rss-feishu.ts'
import {processOrganizerJobs} from '../src/server/cloudflare/library/organizer/book-organizer-jobs.ts'
import {processCoverJobs,drainCoverCleanup} from '../src/server/cloudflare/book-covers/store.ts'
import {sweepReaderFiles} from '../src/server/cloudflare/reader/reader-files.ts'

export async function locked(name,work){
 const c=await pool.getConnection()
 try{
  const [[{acquired}]]=await c.execute('SELECT GET_LOCK(?,0) acquired',[name])
  if(!acquired)return false
  try{await work();return true}
  finally{await c.execute('SELECT RELEASE_LOCK(?)',[name])}
 }finally{c.release()}
}
export async function runJobs(env,now=Date.now(),maintenance=false){
 return locked('reader:jobs',async()=>{
  if(process.env.READER_LAB_FIXTURES==='1'||process.env.NOTIFICATIONS_ENABLED==='1')await runFeishuDaily(env,now)
  if(maintenance){
   await sweepReaderFiles(env)
   await drainCoverCleanup(env)
   if(process.env.READER_LAB_FIXTURES==='1')await processCoverJobs(env,1)
   await processOrganizerJobs(env)
  }
 })
}
export function startJobs(env){
 const cursors=new Map([['rss_articles',0],['device_documents',0],['library_rss_article_state',null],['library_rss_archives',null]])
 async function storage(){
  try{
   for(const [table,after] of cursors){
    const migrate=table.startsWith('library_')?compactSnapshots:compactBatch
    const next=await transaction(c=>migrate(c,table,after),{readCommitted:true})
    if(next===null)cursors.delete(table)
    else cursors.set(table,next)
   }
   await dailyCleanup()
   await collectBodies(pool)
  }catch(e){console.error('RSS maintenance failed',e.code||e.name)}
  finally{setTimeout(storage,cursors.size?5000:600000).unref()}
 }
 setTimeout(storage,30000).unref()
 // Slow image hosts must not hold the digest lock or delay notifications.
 if(process.env.READER_LAB_FIXTURES!=='1'){
  async function covers(){
   let delay=15000
   try{
    await locked('reader:covers',async()=>{
     if((await processCoverJobs(env,3)).processed)delay=1000
    })
   }catch(e){console.error('Cover job failed',e.code||e.name)}
   finally{setTimeout(covers,delay).unref()}
  }
  covers()
 }
 let next=0,busy=false
 async function tick(){
  if(busy)return
  busy=true
  const now=Date.now()
  try{
   if(await runJobs(env,now,now>=next)&&now>=next)next=now+600000
  }catch(e){console.error('Job failed; retry on next tick',e.code||e.name)}
  finally{busy=false}
 }
 tick()
 setInterval(tick,60000).unref()
}
