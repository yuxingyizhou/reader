import {DatabaseSync} from 'node:sqlite'
import {RssArchive} from '../src/server/cloudflare/library/rss/rss-archive.ts'
import {FeedArchive} from './feeds.mjs'
import {exportFeed} from './rss-export.mjs'
import {importArchive} from './archive-import.mjs'
import {pool} from './db.mjs'
import {importSample} from './import.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {withCover} from './cover-sample.mjs'
const sample=withCover(JSON.parse(readFileSync(0,'utf8')))
try{
 const first=await importSample(sample)
 const second=await importSample(sample)
 assert.equal(second,0)
 sample.tables.reader_progress[0].revision++
 await assert.rejects(importSample(sample),/Conflicting row: reader_progress/)
 await assert.rejects(importSample({...sample,object:'AA=='}),/Incorrect source file/)
 const db=new DatabaseSync(':memory:')
 const storage={get:()=>undefined,transactionSync:fn=>fn(),sql:{exec(s,...p){
  const result=db.prepare(s).all(...p)
  return {toArray:()=>result}
 }}}
 const source=new RssArchive(storage)
 const url='https://example.org/frozen.xml'
 const items=Array.from({length:61},(_,i)=>({url:'https://example.org/'+i,id:String(i),title:'归档 '+i,
  publishedAt:i<56?'2026-01-01T00:00:00Z':null,content:i?{format:'text',value:'正文'+i}:undefined}))
 source.store({url,title:'旧归档',items})
 source.invalidate()
 const stream=await Array.fromAsync(exportFeed(storage,url))
 await assert.rejects(importArchive(stream.slice(0,-1)),/Incomplete archive/)
 const count=await importArchive(stream)
 assert.ok(count===61||count===0)
 assert.equal(await importArchive(stream),0)
 const target=new FeedArchive('rss-feed:'+url)
 assert.deepEqual(await target.metadata(),source.metadata())
 const page=await target.page({url},{})
 const next=await target.page({url},{before:page.nextCursor})
 assert.deepEqual([...page.items,...next.items],JSON.parse(JSON.stringify(items)))
 const bad=structuredClone(stream)
 bad[1].row.body_json='{}'
 await assert.rejects(importArchive(bad),/Conflicting archive article/)
 db.close()
 console.log('SQL archive',count,'rows added, 61 compared, repeat, rollback, conflict and cursor OK')
 console.log({first,second,conflict:'rejected',badHash:'rejected'})
}finally{await pool.end()}
