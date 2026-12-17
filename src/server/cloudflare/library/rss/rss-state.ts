import {DEFAULT_RSS_REFRESH_DAYS,RSS_BODY_LIMIT,RSS_FEED_PAGE_SIZE,type FeedArticle,type FeedArticleContent,type RssMark,type RssSettings,type SavedRssArticle} from '../../../../lib/library/rss';
import type {Actor} from '../../protocol';
import {one, read, statement} from '../../db';
import {fail} from '../../errors';
import {ownContent} from '../content-items';
import {integer, keys, record, text, url} from '../validation';

type Row = {article_id:string; read_at:number|null; starred:number};
type SavedRow = Row & {subscription_id:string; title:string; article_json:string; opened_at:number|null;updated_at:number;archived?:number;source_url?:string|null};
const toMark = (row:Row):RssMark => ({id:row.article_id, readAt:row.read_at, starred:Boolean(row.starred)});

export async function rssSettings(db:D1Database,ownerId:string):Promise<RssSettings> {
 const row=await one<RssSettings>(db,'SELECT CASE WHEN show_all=1 THEN NULL ELSE refresh_days END AS days FROM library_rss_settings WHERE owner_id=?',[ownerId]);
 return row??{days:DEFAULT_RSS_REFRESH_DAYS};
}

export function rssSettingsChange(ownerId:string,input:Record<string,unknown>) {
 keys(input,['days']);
 const days=integer(input.days,1,Number.MAX_SAFE_INTEGER);
 if(days===null&&input.days!==null)fail('INVALID_INPUT');
 return {result:{days},statement:statement(`INSERT INTO library_rss_settings(owner_id,refresh_days,show_all) VALUES(?,?,?)
  ON CONFLICT(owner_id) DO UPDATE SET refresh_days=excluded.refresh_days,show_all=excluded.show_all`,ownerId,days??DEFAULT_RSS_REFRESH_DAYS,days===null?1:0)};
}

async function ownedSource(db:D1Database, actor:Actor, sourceId:string) {
 const source=await ownContent(db,actor,sourceId);
 if(source.kind!=='newsletter')fail('FORBIDDEN',403);
 return source;
}

export async function rssMarks(db:D1Database, actor:Actor, sourceId:string, value:unknown) {
 await ownedSource(db,actor,sourceId);
 const {ids}=record(value);
 if(!Array.isArray(ids)||ids.length>RSS_FEED_PAGE_SIZE)fail('INVALID_INPUT');
 const indexed=ids.map(id=>text(id,2000,false));
 const rows=await read<Row>(db,statement(`SELECT article_id, read_at, starred
   FROM library_rss_article_state WHERE subscription_id=? AND article_id IN (SELECT value FROM json_each(?))`,sourceId,JSON.stringify(indexed)));
 return {items:rows.map(toMark)};
}

function savedRow(row:SavedRow):SavedRssArticle{
 return {sourceId:row.subscription_id,sourceTitle:row.title,sourceUrl:row.source_url,archived:!!row.archived,
  article:JSON.parse(row.article_json) as FeedArticle,mark:toMark(row),openedAt:row.opened_at,savedAt:row.updated_at};
}

export async function rssSavedArticle(db:D1Database, actor:Actor, sourceId:string, id:string,
 archivedArticle:(url:string,id:string)=>Promise<FeedArticle|null>, comparePrivate=false) {
 if(!id||id.length>2000)fail('INVALID_INPUT');
 const [archive]=await read<SavedRow>(db,statement(`SELECT subscription_id,article_id,source_title AS title,source_url,
  article_json,1 AS starred,1 AS archived,NULL AS read_at,NULL AS opened_at,saved_at AS updated_at
  FROM library_rss_archives WHERE owner_id=? AND subscription_id=? AND article_id=?`,actor.userId,sourceId,id));
 if(archive)return savedRow(archive);
 const source=await ownedSource(db,actor,sourceId);
 const [row]=await read<SavedRow>(db,statement(`SELECT * FROM library_rss_article_state
   WHERE subscription_id=? AND article_id=?`,sourceId,id));
 const saved=row?savedRow({...row,title:source.title,source_url:source.sourceUrl}):null;
 if(saved?.article.content&&!comparePrivate)return saved;
 const article=source.sourceUrl?await archivedArticle(source.sourceUrl,id):null;
 if(saved?.article.content && (!article?.content || (saved.article.content.value.length>=article.content.value.length && !saved.article.content.truncated)))return saved;
 if(saved)return article?.content?{...saved,article:{...saved.article,content:article.content}}:saved;
 if(!article)fail('NOT_FOUND',404);
 return {sourceId,sourceTitle:source.title,sourceUrl:source.sourceUrl,article,mark:{id,readAt:null,starred:false},openedAt:null,savedAt:null};
}

export async function rssSaved(db:D1Database, actor:Actor, mode:'starred'|'recent', page:number, query='') {
 if(!Number.isSafeInteger(page)||page<1||page>1000)fail('INVALID_INPUT');
 const limit=mode==='recent'?12:30;
 const condition=mode==='recent'?'s.opened_at IS NOT NULL':'s.starred=1';
 const order=mode==='recent'?'opened_at':'updated_at';
 const term=query.trim().slice(0,120).toLowerCase();
 const archiveQuery=mode==='starred'?`UNION ALL
   SELECT subscription_id,article_id,NULL,NULL,1,saved_at,json_remove(article_json,'$.content'),source_title,source_url,1
   FROM library_rss_archives WHERE owner_id=?`:'';
 const rows=await read<SavedRow>(db,statement(`WITH saved AS (
   SELECT s.subscription_id,s.article_id,s.read_at,s.opened_at,s.starred,s.updated_at,
    json_remove(s.article_json,'$.content') AS article_json,c.title,c.source_url,0 AS archived
   FROM library_content_items c JOIN library_rss_article_state s ON c.id=s.subscription_id
   WHERE c.owner_id=? AND c.kind='newsletter' AND ${condition}
   ${archiveQuery}
  )
  SELECT * FROM saved
  WHERE instr(lower(title),?)>0 OR instr(lower(json_extract(article_json,'$.title')),?)>0
  ORDER BY ${order} DESC, subscription_id,article_id LIMIT ? OFFSET ?`,
  actor.userId,...(mode==='starred'?[actor.userId]:[]),term,term,limit+1,(page-1)*limit));
 return {items:rows.slice(0,limit).map(savedRow),more:rows.length>limit};
}

export async function rssMarkChange(db:D1Database, actor:Actor, sourceId:string, input:Record<string,unknown>, now:number) {

 keys(input,['article','read','starred','opened']);
 if(input.starred===false&&input.read===undefined&&input.opened===undefined){
  const id=text(record(input.article).id,2000,false)!;
  const archive=await one(db,'SELECT 1 FROM library_rss_archives WHERE owner_id=? AND subscription_id=? AND article_id=?',
   [actor.userId,sourceId,id]);
  if(archive)return {result:{id,readAt:null,starred:false},statement:statement(
   'DELETE FROM library_rss_archives WHERE owner_id=? AND subscription_id=? AND article_id=?',actor.userId,sourceId,id)};
 }
 await ownedSource(db,actor,sourceId);
 if((input.read!==undefined&&typeof input.read!=='boolean')||(input.starred!==undefined&&typeof input.starred!=='boolean')||
    (input.opened!==undefined&&input.opened!==true)||(input.read===undefined&&input.starred===undefined&&!input.opened))fail('INVALID_INPUT');
 const article=record(input.article);
 keys(article,['id','title','url','publishedAt','summary','content','imageUrl']);
 const publishedAt=text(article.publishedAt,32);
 if(publishedAt&&(!Number.isFinite(Date.parse(publishedAt))||new Date(publishedAt).toISOString()!==publishedAt))fail('INVALID_INPUT');
 const href=url(article.url);
 if(!href)fail('INVALID_INPUT');
 const value:FeedArticle={id:text(article.id,2000,false)!,title:text(article.title,300,false)!,url:href,publishedAt,summary:text(article.summary,1200)||''};
 if(article.imageUrl!==undefined){const imageUrl=url(article.imageUrl);if(imageUrl?.startsWith('https:'))value.imageUrl=imageUrl;}
 if(article.content!==undefined){
  const content=record(article.content);keys(content,['format','value','truncated']);
  if((content.format!=='html'&&content.format!=='text')||typeof content.value!=='string'||!content.value.trim()||content.value.length>RSS_BODY_LIMIT||
     (content.truncated!==undefined&&typeof content.truncated!=='boolean'))fail('INVALID_INPUT');
  value.content=content as unknown as FeedArticleContent;
 }
 const current=await one<Row>(db,'SELECT article_id, read_at, starred FROM library_rss_article_state WHERE subscription_id=? AND article_id=?',[sourceId,value.id]);
 const readAt=input.opened||input.read===true?now:input.read===false?null:current?.read_at??null;
 const starred=typeof input.starred==='boolean'?input.starred:Boolean(current?.starred);
 return {result:{id:value.id,readAt,starred}, statement:statement(`INSERT INTO library_rss_article_state
   (subscription_id,article_id,article_json,read_at,opened_at,starred,updated_at) VALUES(?,?,?,?,?,?,?)
   ON CONFLICT(subscription_id,article_id) DO UPDATE SET article_json=CASE
   WHEN json_type(excluded.article_json,'$.content') IS NULL AND json_type(article_json,'$.content') IS NOT NULL
   THEN json_set(excluded.article_json,'$.content',json_extract(article_json,'$.content')) ELSE excluded.article_json END,
   read_at=excluded.read_at, opened_at=COALESCE(excluded.opened_at,opened_at),
   updated_at=CASE WHEN starred=0 AND excluded.starred=1 THEN excluded.updated_at ELSE updated_at END,
   starred=excluded.starred`,
   sourceId,value.id,JSON.stringify(value),readAt,input.opened?now:null,starred?1:0,now)};
}
