import {pool} from './db.mjs'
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
  await runFeishuDaily(env,now)
  if(maintenance){
   await sweepReaderFiles(env)
   await drainCoverCleanup(env)
   await processCoverJobs(env,1)
   await processOrganizerJobs(env)
  }
 })
}
export function startJobs(env){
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
