export const OPENAI_RSS='https://openai.com/news/rss.xml';
export interface FeedArticle {id:string;title:string;url:string;publishedAt:string|null;summary:string}
export interface RssFeed {url:string;title:string;description:string;siteUrl:string|null;items:FeedArticle[];fetchedAt:string}
export interface RssMark {id:string;readAt:number|null;starred:boolean}
export interface SavedRssArticle {sourceId:string;sourceTitle:string;article:FeedArticle;mark:RssMark;openedAt:number|null}
