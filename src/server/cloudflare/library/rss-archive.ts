import {RSS_FEED_PAGE_SIZE,type FeedArticle,type FeedArticleContent,type RssFeed,type RssFeedCursor,type RssFeedPage} from '../../../lib/library/rss';

type FeedMetadata=Omit<RssFeed,'items'|'stale'>;
type LegacyMetadata=FeedMetadata&{chunks:number};
type ArticleRow={sequence:number;published_at:number;summary_json:string;body_json:string|null};
export type RssArchivePage={before?:RssFeedCursor;dates?:[number,number];summaries?:boolean;cacheOnly?:boolean};
const legacyMetadataKey='rss-feed:metadata';
const undated=-8640000000000001;

function articleFromRow(row:ArticleRow):FeedArticle {
 const summary=JSON.parse(row.summary_json) as FeedArticle;
 return row.body_json?{...summary,content:JSON.parse(row.body_json) as FeedArticleContent}:summary;
}

export class RssArchive {
 private readonly sql:SqlStorage;

 constructor(private readonly storage:DurableObjectStorage){
  this.sql=storage.sql;
  this.sql.exec(`CREATE TABLE IF NOT EXISTS rss_archive_feed (
   id INTEGER PRIMARY KEY CHECK(id=1), metadata TEXT NOT NULL, refresh_due INTEGER NOT NULL DEFAULT 0
  )`);
  this.sql.exec(`CREATE TABLE IF NOT EXISTS rss_archive_articles (
   sequence INTEGER PRIMARY KEY AUTOINCREMENT, article_id TEXT NOT NULL UNIQUE, url TEXT NOT NULL UNIQUE, published_at INTEGER NOT NULL,
   summary_json TEXT NOT NULL, body_json TEXT
  )`);
  this.sql.exec('CREATE INDEX IF NOT EXISTS rss_archive_by_date ON rss_archive_articles(published_at DESC, sequence DESC)');
 }

 async migrate(){
  const legacy=await this.storage.list<LegacyMetadata|FeedArticle[]>({prefix:'rss-feed:'});
  const old=legacy.get(legacyMetadataKey) as LegacyMetadata|undefined;
  if(old&&!this.metadata()){
   const {chunks,...metadata}=old;
   const items=Array.from({length:chunks},(_,index)=>legacy.get('rss-feed:items:'+index) as FeedArticle[]|undefined);
   this.store({...metadata,items:items.flatMap(chunk=>chunk??[])});
  }
  if(legacy.size)await this.storage.delete([...legacy.keys()]);
  await this.storage.deleteAlarm();
  return this;
 }

 metadata(){
  const [row]=this.sql.exec<{metadata:string;refresh_due:number}>('SELECT metadata,refresh_due FROM rss_archive_feed WHERE id=1').toArray();
  return row?{feed:JSON.parse(row.metadata) as FeedMetadata,refreshDue:!!row.refresh_due}:null;
 }

 store(feed:RssFeed){
  const {items,...metadata}=feed;
  this.storage.transactionSync(()=>{
   // Preserve the feed order for articles first seen together with the same date.
   for(let index=items.length-1;index>=0;index--){
    const {content,...article}=items[index];
    this.sql.exec('DELETE FROM rss_archive_articles WHERE url=? AND article_id<>?',article.url,article.id);
    this.sql.exec(`INSERT INTO rss_archive_articles(article_id,url,published_at,summary_json,body_json)
     VALUES(?,?,?,?,?) ON CONFLICT(article_id) DO UPDATE SET
      url=excluded.url,published_at=excluded.published_at,summary_json=excluded.summary_json,
      body_json=coalesce(excluded.body_json,rss_archive_articles.body_json)
     WHERE rss_archive_articles.summary_json IS NOT excluded.summary_json OR
      (excluded.body_json IS NOT NULL AND rss_archive_articles.body_json IS NOT excluded.body_json)`,
     article.id,article.url,article.publishedAt?Date.parse(article.publishedAt):undated,JSON.stringify(article),content?JSON.stringify(content):null);
   }
   this.sql.exec(`INSERT INTO rss_archive_feed(id,metadata) VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET metadata=excluded.metadata,refresh_due=0`,JSON.stringify(metadata));
  });
 }

 invalidate(){this.sql.exec('UPDATE rss_archive_feed SET refresh_due=1 WHERE id=1');}

 page(feed:FeedMetadata,options:RssArchivePage):RssFeedPage{
  const conditions:string[]=[],bindings:(string|number)[]=[];
  if(options.dates){
   conditions.push('published_at BETWEEN ? AND ?');
   bindings.push(...options.dates);
  }
  if(options.before){
   conditions.push('(published_at,sequence)<(?,?)');
   bindings.push(...options.before);
  }
  const where=conditions.length?'WHERE '+conditions.join(' AND '):'';
  const rows=this.sql.exec<ArticleRow>(`SELECT sequence,published_at,summary_json,${options.summaries?'NULL AS body_json':'body_json'}
   FROM rss_archive_articles ${where} ORDER BY published_at DESC,sequence DESC LIMIT ?`,
   ...bindings,RSS_FEED_PAGE_SIZE+1).toArray();
  const page=rows.slice(0,RSS_FEED_PAGE_SIZE),last=page.at(-1);
  return {...feed,items:page.map(articleFromRow),
   ...(last&&rows.length>RSS_FEED_PAGE_SIZE?{nextCursor:[last.published_at,last.sequence]}:{})};
 }

 article(id:string){
  const [row]=this.sql.exec<ArticleRow>('SELECT sequence,published_at,summary_json,body_json FROM rss_archive_articles WHERE article_id=?',id).toArray();
  return row?articleFromRow(row):null;
 }
}
