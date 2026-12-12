import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {exportFeed} from './rss-export.mjs'
test('read frozen SQL history including undated articles, gaps and legacy chunks',async()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE rss_archive_feed(id INTEGER,metadata TEXT,refresh_due INTEGER);
 INSERT INTO rss_archive_feed VALUES(1,'{}',1);
 CREATE TABLE rss_archive_articles(sequence INTEGER PRIMARY KEY,article_id TEXT,url TEXT,published_at INTEGER,summary_json TEXT,body_json TEXT)`)
 for(let i=1;i<=19;i++)db.prepare('INSERT INTO rss_archive_articles VALUES(?,?,?,?,?,?)').run(i*2,String(i),'https://example.org/'+i,-8640000000000001,'{}',i===1?null:'{"text":"历史"}')
 const kv=new Map([['rss-feed:metadata',{chunks:1}],['rss-feed:items:0',[{id:'old'}]]])
 const storage={get:k=>kv.get(k),sql:{exec:(s,...p)=>({toArray:()=>db.prepare(s).all(...p)})}}
 const snapshot=()=>Array.fromAsync(exportFeed(storage,'https://example.org/feed'))
 const result=await snapshot()
 assert.equal(result.at(-1).count,19)
 assert.equal(result.at(-2).row.sequence,38)
 assert.equal(result.at(-2).row.body_json,'{"text":"历史"}')
 assert.equal(result.find(x=>x.kind==='article').row.body_json,null)
 assert.equal(result[1].items[0].id,'old')
 assert.equal(kv.size,2)
 kv.delete('rss-feed:items:0')
 await assert.rejects(snapshot(),/Missing legacy chunk/)
 db.close()
})
