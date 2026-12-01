import type {FeedArticle, RssMark, SavedRssArticle} from '../../../lib/library/rss';
import type {Actor} from '../protocol';
import {one, read, statement} from '../db';
import {fail} from '../errors';
import {ownContent} from './content-items';
import {keys, record, text, url} from './validation';

type Row = {article_id:string; read_at:number|null; starred:number};
type SavedRow = Row & {subscription_id:string; title:string; article_json:string; opened_at:number|null};
const toMark = (row:Row):RssMark => ({id:row.article_id, readAt:row.read_at, starred:Boolean(row.starred)});

async function ownedSource(db:D1Database, actor:Actor, sourceId:string) {
 const source=await ownContent(db,actor,sourceId);
 if(source.kind!=='newsletter')fail('FORBIDDEN',403);
 return source;
}

export async function rssMarks(db:D1Database, actor:Actor, sourceId:string, value:unknown) {
 await ownedSource(db,actor,sourceId);
 const {ids}=record(value);
 if(!Array.isArray(ids)||ids.length>50)fail('INVALID_INPUT');
 const indexed=ids.map(id=>text(id,2000,false));
 const rows=await read<Row>(db,statement(`SELECT article_id, read_at, starred
   FROM library_rss_article_state WHERE subscription_id=? AND article_id IN (SELECT value FROM json_each(?))`,sourceId,JSON.stringify(indexed)));
 return {items:rows.map(toMark)};
}

export async function rssSavedArticle(db:D1Database, actor:Actor, sourceId:string, id:string) {
 const source=await ownedSource(db,actor,sourceId);
 const [row]=await read<SavedRow>(db,statement(`SELECT * FROM library_rss_article_state
   WHERE subscription_id=? AND article_id=?`,sourceId,id));
 if(!row)fail('NOT_FOUND',404);
 return {sourceId,sourceTitle:source.title,article:JSON.parse(row.article_json) as FeedArticle,mark:toMark(row),openedAt:row.opened_at};
}

export async function rssSaved(db:D1Database, actor:Actor, mode:'starred'|'recent', page:number) {
 if(!Number.isSafeInteger(page)||page<1||page>1000)fail('INVALID_INPUT');
 const limit=mode==='recent'?12:30;
 const condition=mode==='recent'?'s.opened_at IS NOT NULL':'s.starred=1';
 const order=mode==='recent'?'s.opened_at':'s.updated_at';
 const rows=await read<SavedRow>(db,statement(`SELECT s.*, c.title
   FROM library_content_items c JOIN library_rss_article_state s ON c.id=s.subscription_id
   WHERE c.owner_id=? AND c.kind='newsletter' AND ${condition}
   ORDER BY ${order} DESC, s.subscription_id, s.article_id LIMIT ? OFFSET ?`,actor.userId,limit+1,(page-1)*limit));
 const items:SavedRssArticle[]=rows.slice(0,limit).map(row=>({sourceId:row.subscription_id,sourceTitle:row.title,
   article:JSON.parse(row.article_json) as FeedArticle,mark:toMark(row),openedAt:row.opened_at}));
 return {items,more:rows.length>limit};
}

export async function rssMarkChange(db:D1Database, actor:Actor, sourceId:string, input:Record<string,unknown>, now:number) {
 await ownedSource(db,actor,sourceId);
 keys(input,['article','read','starred','opened']);
 if((input.read!==undefined&&typeof input.read!=='boolean')||(input.starred!==undefined&&typeof input.starred!=='boolean')||
    (input.opened!==undefined&&input.opened!==true)||(input.read===undefined&&input.starred===undefined&&!input.opened))fail('INVALID_INPUT');
 const article=record(input.article);
 keys(article,['id','title','url','publishedAt','summary']);
 const publishedAt=text(article.publishedAt,32);
 if(publishedAt&&(!Number.isFinite(Date.parse(publishedAt))||new Date(publishedAt).toISOString()!==publishedAt))fail('INVALID_INPUT');
 const href=url(article.url);
 if(!href)fail('INVALID_INPUT');
 const value:FeedArticle={id:text(article.id,2000,false)!,title:text(article.title,300,false)!,url:href,publishedAt,summary:text(article.summary,1200)||''};
 const current=await one<Row>(db,'SELECT article_id, read_at, starred FROM library_rss_article_state WHERE subscription_id=? AND article_id=?',[sourceId,value.id]);
 const readAt=input.opened||input.read===true?now:input.read===false?null:current?.read_at??null;
 const starred=typeof input.starred==='boolean'?input.starred:Boolean(current?.starred);
 return {result:{id:value.id,readAt,starred}, statement:statement(`INSERT INTO library_rss_article_state
   (subscription_id,article_id,article_json,read_at,opened_at,starred,updated_at) VALUES(?,?,?,?,?,?,?)
   ON CONFLICT(subscription_id,article_id) DO UPDATE SET article_json=excluded.article_json,
   read_at=excluded.read_at, opened_at=COALESCE(excluded.opened_at,opened_at),
   starred=excluded.starred, updated_at=excluded.updated_at`,
   sourceId,value.id,JSON.stringify(value),readAt,input.opened?now:null,starred?1:0,now)};
}
