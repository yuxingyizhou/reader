import {pack,unpack,archive} from './rss-storage.mjs'
import {betterContent} from './rss-body.mjs'
import {pool,transaction} from './db.mjs'
import {digest} from './files.mjs'
import {RSS_FEED_PAGE_SIZE} from '../src/lib/library/rss.ts'

function article(row){
 const item=JSON.parse(row.summary_json)
 if(row.packed||row.body_json)item.content=unpack(row)
 return item
}
export class FeedArchive {
 constructor(name){this.key=digest(name)}
 async metadata(){
  const [[row]]=await pool.execute('SELECT metadata,refresh_due FROM rss_feeds WHERE id=?',[this.key])
  return row?{feed:JSON.parse(row.metadata),refreshDue:!!row.refresh_due}:null
 }
 async invalidate(){await pool.execute('UPDATE rss_feeds SET refresh_due=1 WHERE id=?',[this.key])}
 async store({items,...feed}){
  // The metadata upsert serializes updates for this feed. Avoid locking empty
  // index gaps shared with other feeds when looking for replaced article URLs.
  const store=async c=>{
   await c.execute('INSERT INTO rss_feeds(id,metadata) VALUES(?,?) ON DUPLICATE KEY UPDATE metadata=VALUES(metadata),refresh_due=0',[this.key,JSON.stringify(feed)])
   for(let i=items.length-1;i>=0;i--){
    const {content,...item}=items[i],url=digest(item.url)
    await c.execute('DELETE FROM rss_articles WHERE feed_id=? AND url_hash=? AND article_id<>?',[this.key,url,item.id])
    const [[previous]]=await c.execute(archive+'WHERE feed_id=? AND article_hash=UNHEX(SHA2(?,256))',[this.key,item.id])
    const prior=previous&&unpack(previous)
    const next=betterContent(prior,content)?prior:content
    const body=previous?.rss_body_id&&JSON.stringify(next)===JSON.stringify(prior)?previous.rss_body_id:await pack(c,next)
    await c.execute(`INSERT INTO rss_articles(feed_id,article_id,url_hash,published_at,summary_json,rss_body_id)
     VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE url_hash=VALUES(url_hash),published_at=VALUES(published_at),
     summary_json=VALUES(summary_json),body_json=NULL,rss_body_id=VALUES(rss_body_id)`,
     [this.key,item.id,url,item.publishedAt?Date.parse(item.publishedAt):-8640000000000001,JSON.stringify(item),body])
   }
  }
  for(let attempt=0;;attempt++){
   try{return await transaction(store,{readCommitted:true})}
   catch(e){
    if(e.code!=='ER_LOCK_DEADLOCK'||attempt>=3)throw e
    await new Promise(resolve=>setTimeout(resolve,25*2**attempt+Math.random()*25))
   }
  }
 }
 async page(feed,{dates,before,summaries}){
  const args=[this.key]
  let filter='feed_id=?'
  if(dates){filter+=' AND published_at BETWEEN ? AND ?';args.push(...dates)}
  if(before){filter+=' AND (published_at,seq)<(?,?)';args.push(...before)}
  const [rows]=await pool.query(`${summaries?'SELECT seq,published_at,summary_json FROM rss_articles ':archive}WHERE ${filter} ORDER BY published_at DESC,seq DESC LIMIT ?`,[...args,RSS_FEED_PAGE_SIZE+1])
  const page=rows.slice(0,RSS_FEED_PAGE_SIZE),last=page.at(-1)
  return {...feed,items:page.map(article),...(rows.length>page.length?{nextCursor:[last.published_at,last.seq]}:{})}
 }
 async article(id){
  const [[row]]=await pool.execute(archive+'WHERE feed_id=? AND article_id=?',[this.key,id])
  return row?article(row):null
 }
}
