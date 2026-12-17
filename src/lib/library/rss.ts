export const OPENAI_RSS='https://openai.com/news/rss.xml';
export const RSS_BODY_LIMIT=40_000;
export const RSS_FEED_MAX_MIB=8;
export const RSS_CACHE_CLEAR_BATCH=20;
export const DEFAULT_RSS_REFRESH_DAYS=30;
export interface RssSettings {days:number|null}
export interface FeedArticleContent {format:'html'|'text';value:string;truncated?:boolean}
export interface FeedArticle {id:string;title:string;url:string;publishedAt:string|null;summary:string;content?:FeedArticleContent;imageUrl?:string}
export interface RssFeed {url:string;title:string;description:string;siteUrl:string|null;iconUrl?:string;items:FeedArticle[];fetchedAt:string;stale?:boolean;supplemented?:boolean}
export const RSS_FEED_PAGE_SIZE=50;
export type RssFeedCursor=[publishedAt:number,sequence:number];
export interface RssFeedPage extends RssFeed {nextCursor?:RssFeedCursor}
export interface RssMark {id:string;readAt:number|null;starred:boolean}
export interface SavedRssArticle {archived?:boolean;sourceUrl?:string|null;sourceId:string;sourceTitle:string;article:FeedArticle;mark:RssMark;openedAt:number|null;savedAt:number}
export type RssArticleDetail=Omit<SavedRssArticle,'savedAt'>&{savedAt:number|null};

export function rssImageUrl(value:string,base:string){
 if(!value.trim())return;
 try{
  const url=new URL(value,base),host=url.hostname;
  if(url.protocol==='https:'&&url.href.length<=2000&&!url.username&&!url.password&&!url.port&&host.includes('.')&&!host.includes(':')&&
     !/^\d+(\.\d+)*$/.test(host)&&!/(^|\.)(localhost|local|internal|lan|home)\.?$/i.test(host))return url.href;
 }catch{/* Broken artwork can be omitted. */}
}

export interface RssFeishuSettings {enabled:boolean;time:string;timezone:string;configured:boolean;nextRunAt:number|null;revision:number;lastRun:{day:string;status:'running'|'sent'|'failed'|'unknown'|'cancelled';sources:number;failed:number;articles:number;finishedAt:number|null}|null}
export interface RssFeishuPatch {enabled:boolean;time:string;timezone:string;revision:number;webhook?:string;secret?:string;disconnect?:boolean}
export type RssImportPreview={
 total:number;valid:number;invalid:number;skipped:number;upgraded:number;groups:number;
 sample:{title:string;category:string|null}[];
};
export type RssImportResult={added:number;skipped:number;invalid:number};

export type RssCacheClearResult={cleared:number;failed:number};
export type RssDeleteSelection={emptyGroups:true}|{all:true}|{group:string}|{ids:string[]}|{filter:{query:string;category:string}};
export type RssDeletePreview={token:string;emptyGroups?:number;sources:number;history:number;starred:number;published:number;sample:string[]};
export type RssDeleteResult={sources:number;history:number;kept:number;removedIds:string[]};
