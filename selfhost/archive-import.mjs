import {digest} from './files.mjs'
import {transaction} from './db.mjs'
import {feedUrl} from '../src/server/cloudflare/library/rss/rss.ts'

// One frozen SQL archive per transaction. Reject mixed or incomplete streams.
// seq is global in MySQL. Keep original sequence in the mapping for reconciliation.
export async function importArchive(records){
 return transaction(async c=>{
  let key,previous=0,count=0,complete=false,existing=false
  for await(const record of records){
   const url=feedUrl(record.feed)
   const id=digest('rss-feed:'+url)
   if(complete||key&&key!==id)throw Error('Unexpected archive data')
   if(record.kind==='sql-metadata'&&!key){
    key=id
    const {metadata,refresh_due}=record.metadata
    if(feedUrl(JSON.parse(metadata).url)!==url||![0,1].includes(refresh_due))throw Error('Invalid metadata')
    const [[old]]=await c.execute('SELECT metadata,refresh_due FROM rss_feeds WHERE id=? FOR UPDATE',[key])
    if(old){
     existing=true
     if(old.metadata!==metadata||old.refresh_due!==refresh_due)throw Error('Conflicting archive metadata')
    }else await c.execute('INSERT INTO rss_feeds(id,metadata,refresh_due) VALUES(?,?,?)',[key,metadata,refresh_due])
   }else if(key&&record.kind==='article'){
    const r=record.row,s=JSON.parse(r.summary_json)
    if(!Number.isSafeInteger(r.sequence)||r.sequence<=previous||s.id!==r.article_id||s.url!==r.url||
       (s.publishedAt?Date.parse(s.publishedAt):-8640000000000001)!==r.published_at)throw Error('Invalid archive article')
    if(r.body_json!==null)JSON.parse(r.body_json)
    const values=[key,r.article_id,digest(r.url),r.published_at,r.summary_json,r.body_json,r.sequence]
    if(!existing)await c.execute('INSERT INTO rss_articles(feed_id,article_id,url_hash,published_at,summary_json,body_json,source_sequence) VALUES(?,?,?,?,?,?,?)',values)
    const [[out]]=await c.execute('SELECT feed_id,article_id,url_hash,published_at,summary_json,body_json,source_sequence FROM rss_articles WHERE feed_id=? AND source_sequence=?',[key,r.sequence])
    if(!out||Object.values(out).some((v,i)=>v!==values[i]))throw Error('Conflicting archive article')
    previous=r.sequence
    count++
   }else if(key&&record.kind==='sql-count'){
    const [[{n}]]=await c.execute('SELECT COUNT(*) n FROM rss_articles WHERE feed_id=?',[key])
    if(n!==count||record.count!==count)throw Error('Archive count mismatch')
    complete=true
   }else throw Error('Unresolved archive format or legacy data')
  }
  if(!complete)throw Error('Incomplete archive')
  return existing?0:count
 })
}
