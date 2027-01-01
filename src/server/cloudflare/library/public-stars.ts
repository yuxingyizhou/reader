import {sha256Hex} from '../../../lib/digest';
import type {SharedArticle} from '../../../lib/library/models';
import type {Actor} from '../protocol';
import {rssSaved} from './rss/rss-state';

export const sourceKey=async(id:string)=>(await sha256Hex('subscription:'+id)).slice(0,24);
function articleLink(value:unknown){
 if(typeof value!=='string')return;
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||/\.(local|internal|localhost)$/.test(u.hostname)||/token|secret|auth|private|signature|[a-z0-9_-]{40}/i.test(decodeURIComponent(u.pathname)))return;
  return u.href;
 }catch{return;}
}
export function sanitizeStars(value:unknown):SharedArticle[]{
 const seen=new Set<string>(),out:SharedArticle[]=[];
 if(!Array.isArray(value))return out;
 for(const a of value){
  if(!a||typeof a.title!=='string'||typeof a.sourceTitle!=='string'||typeof a.source!=='string'||!/^[a-f0-9]{24}$/.test(a.source))continue;
  const url=articleLink(a.url),key=url||a.source+'|'+a.title;
  if(seen.has(key))continue;
  seen.add(key);
  const publishedAt=typeof a.publishedAt==='string'&&Number.isFinite(Date.parse(a.publishedAt))?new Date(a.publishedAt).toISOString().slice(0,10):undefined;
  out.push({title:a.title.slice(0,500),sourceTitle:a.sourceTitle.slice(0,250),source:a.source,...(url?{url}:{}),...(publishedAt?{publishedAt}:{})});
 }
 return out;
}
export async function publicStars(db:D1Database,actor:Actor){
 const all:SharedArticle[]=[];
 for(let page=1;;page++){
  const {items,more}=await rssSaved(db,actor,'starred',page);
  for(const {mark,sourceId,sourceTitle,article} of items){
   if(mark.starred)all.push({source:await sourceKey(sourceId),sourceTitle,title:article.title,url:article.url,publishedAt:article.publishedAt??undefined});
  }
  if(!more)return sanitizeStars(all);
 }
}
