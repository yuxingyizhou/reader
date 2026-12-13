// Run only inside a disposable MySQL rehearsal.
import {FeedArchive} from './feeds.mjs'
import {pool} from './db.mjs'
import assert from 'node:assert/strict'
const prefix='https://reader-feed.example.org/load/'+crypto.randomUUID()
const counts={}
try{
 for(let round=0;round<12;round++){
  const work=Array.from({length:4},(_,n)=>{
   const url=prefix+'/'+round+'/'+n
   const feed=new FeedArchive('rss-feed:'+url)
   return feed.store({url,items:Array.from({length:56},(_,i)=>({id:String(i),url:url+'/'+i,title:'文章'}))})
  })
  for(const r of await Promise.allSettled(work)){
   const key=r.status==='fulfilled'?'ok':r.reason.code||r.reason.name
   counts[key]=(counts[key]||0)+1
  }
 }
 console.log(counts)
 assert.equal(counts.ok,48)
}finally{await pool.end()}
