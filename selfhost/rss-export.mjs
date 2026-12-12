// Run only against a frozen per-feed snapshot. Never call RssArchive.migrate() here:
// it deletes legacy keys. This reader deliberately has no public HTTP endpoint.
export async function* exportFeed(storage,feed){
 const rows=(sql,...args)=>storage.sql.exec(sql,...args).toArray()
 const tables=rows("SELECT name FROM sqlite_master WHERE type='table'").map(r=>r.name)
 const legacy=await storage.get('rss-feed:metadata')
 const current=tables.includes('rss_archive_feed')
 if(current!==tables.includes('rss_archive_articles'))throw Error('Incomplete SQL schema')
 if(legacy){
  if(!Number.isSafeInteger(legacy.chunks)||legacy.chunks<0)throw Error('Invalid chunk count')
  yield {feed,kind:'legacy-metadata',legacy}
  for(let i=0;i<legacy.chunks;i++){
   const items=await storage.get('rss-feed:items:'+i)
   if(!Array.isArray(items))throw Error('Missing legacy chunk '+i)
   yield {feed,kind:'legacy',index:i,items}
  }
 }
 if(!current&&!legacy)throw Error('No archive located')
 if(!current)return
 const [metadata]=rows('SELECT metadata,refresh_due FROM rss_archive_feed WHERE id=1')
 if(!metadata)throw Error('No SQL metadata')
 yield {feed,kind:'sql-metadata',metadata}
 const count=rows('SELECT COUNT(*) AS n FROM rss_archive_articles')[0].n
 let cursor=0,seen=0
 while(seen<count){
  const page=rows('SELECT sequence,article_id,url,published_at,summary_json,body_json FROM rss_archive_articles WHERE sequence>? ORDER BY sequence LIMIT 8',cursor)
  if(!page.length)throw Error('Archive truncated')
  for(const row of page){
   if(!Number.isSafeInteger(row.sequence)||row.sequence<=cursor)throw Error('Invalid cursor')
   cursor=row.sequence
   seen++
   yield {feed,kind:'article',row}
  }
 }
 if(seen!==count)throw Error('Count changed')
 yield {feed,kind:'sql-count',count}
}
