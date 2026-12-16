import {DOMParser,XMLSerializer,type Element as XmlElement} from '@xmldom/xmldom';
import {rssImageUrl,RSS_BODY_LIMIT,RSS_CACHE_CLEAR_BATCH,RSS_FEED_MAX_MIB,type RssCacheClearResult,type RssFeed,type FeedArticle,type FeedArticleContent} from '../../../../lib/library/rss';
import {fail,json,DomainError} from '../../errors';
import {body} from '../../security';
import {read,statement} from '../../db';
import {keys,record} from '../validation';
import type {Env} from '../../env';
import type {ReadingCoordinator} from '../../coordinator';
import {rssSettings} from './rss-state';
import type {RssArchivePage} from './rss-archive';
const MAX_BYTES=RSS_FEED_MAX_MIB*1024*1024;
const DAY_MS=24*60*60*1000;
const MOVED_FEEDS=new Map([
 ['https://www.dwarkeshpatel.com/feed','https://www.dwarkesh.com/feed'],
]);
export function feedUrl(value:unknown){
 if(typeof value!=='string'||value.length>2000)fail('RSS_INVALID_URL');
 let u:URL;try{u=new URL(value);}catch{fail('RSS_INVALID_URL');}
 const host=u.hostname.toLowerCase();
 if(u.protocol!=='https:'||u.username||u.password||u.port||!host.includes('.')||host.includes(':')||/^\d+(\.\d+)*$/.test(host)||/(^|\.)(localhost|local|internal|lan|home|test|invalid|example|onion)\.?$/.test(host)||host.endsWith('.'))fail('RSS_INVALID_URL');
 u.hash='';return u.href;
}
function child(node:XmlElement,name:string){for(let i=0;i<node.childNodes.length;i++){const n=node.childNodes.item(i);if(n?.nodeType===1&&(n as XmlElement).localName===name)return n as XmlElement;}return null;}
function text(node:XmlElement|null,max:number){return (node?.textContent||'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function link(value:string,base:string){if(!value.trim())return null;try{const u=new URL(value,base);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&u.href.length<=2000?u.href:null;}catch{return null;}}
function feedContent(item:XmlElement,atom:boolean):FeedArticleContent|undefined {
 const supplied=child(item,atom?'content':'encoded');
 let format:FeedArticleContent['format']='html';
 let value='';
 if(supplied){
  const type=supplied.getAttribute('type')||'text';
  if(atom&&supplied.hasAttribute('src'))return;
  if(atom&&!['text','html','xhtml','text/plain','text/html','application/xhtml+xml'].includes(type))return;
  if(atom&&(type==='text'||type==='text/plain'))format='text';
  if(atom&&(type==='xhtml'||type==='application/xhtml+xml')){
   const wrapper=child(supplied,'div');if(!wrapper)return;
   const serializer=new XMLSerializer();
   for(let i=0;i<wrapper.childNodes.length;i++){const node=wrapper.childNodes.item(i);if(node)value+=serializer.serializeToString(node);}
  }else value=supplied.textContent||'';
 }else if(!atom){
  const description=child(item,'description')?.textContent||'';
  if(description.length>1200||/<(?:h[1-6]|blockquote|pre|ul|ol|img)\b/i.test(description))value=description;
 }
 value=value.trim();
 if(!value)return;
 return {format,value:value.slice(0,RSS_BODY_LIMIT),...(value.length>RSS_BODY_LIMIT?{truncated:true}:{})};
}
function feedImage(item:XmlElement,base:string,body?:FeedArticleContent){
 for(let i=0;i<item.childNodes.length;i++){
  const node=item.childNodes.item(i) as XmlElement;
  if(node?.nodeType!==1)continue;
  const media=node.namespaceURI==='http://search.yahoo.com/mrss/';
  const image=node.getAttribute('type')?.startsWith('image/')||node.getAttribute('medium')==='image';
  if((media&&(node.localName==='thumbnail'||node.localName==='content'&&image))||
   (node.localName==='enclosure'&&image)||(node.localName==='link'&&node.getAttribute('rel')==='enclosure'&&image)){
   const url=rssImageUrl(node.getAttribute('url')||node.getAttribute('href')||'',base);
   if(url)return url;
  }
 }
 if(body?.format==='html'){
  const firstImage=/<img\b[^>]*?\s+src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(body.value);
  if(firstImage)return rssImageUrl((firstImage[1]||firstImage[2]||firstImage[3]).replace(/&amp;/g,'&'),base);
 }
}
export function parseFeed(xml:string,url:string,now=Date.now()):RssFeed{
 if(new TextEncoder().encode(xml).length>MAX_BYTES)fail('RSS_INVALID_FEED',422);
 return parseFeedXml(xml,url,now);
}
function parseFeedXml(xml:string,url:string,now=Date.now()):RssFeed{
 if(!xml||/<!DOCTYPE|<!ENTITY/i.test(xml))fail('RSS_INVALID_FEED',422);
 let root:XmlElement;
 try{
  const doc=new DOMParser({onError:(level,message)=>{
   // xmldom preserves the literal text for a bare ampersand (e.g. AT&T).
   if(level==='error'&&message==='EntityRef: expecting ;')return;
   // Unicode replacement characters can occur as text in otherwise well-formed feeds.
   if(level==='warning'&&message.startsWith('Unicode replacement character detected'))return;
   throw Error('XML');
  }}).parseFromString(xml,'application/xml');
  root=doc.documentElement!;
 }catch{fail('RSS_INVALID_FEED',422);}
 const atom=root?.localName==='feed',channel=atom?root:root?.localName==='rss'?child(root,'channel'):null;if(!channel)fail('RSS_INVALID_FEED',422);
 const atomLink=(n:XmlElement)=>{for(let i=0;i<n.childNodes.length;i++){const c=n.childNodes.item(i) as XmlElement;if(c?.nodeType===1&&c.localName==='link'&&(!c.getAttribute('rel')||c.getAttribute('rel')==='alternate'))return c.getAttribute('href')||'';}return '';};
 const title=text(child(channel,'title'),300)||new URL(url).hostname,siteUrl=link(atom?atomLink(channel):text(child(channel,'link'),2000),url);
 const items:{article:Omit<FeedArticle,'summary'>;node:XmlElement}[]=[],seen=new Set<string>();
 for(let i=0;i<channel.childNodes.length;i++){
  const n=channel.childNodes.item(i) as XmlElement;if(n?.nodeType!==1||n.localName!==(atom?'entry':'item'))continue;
  const href=link(atom?atomLink(n):text(child(n,'link'),2000),siteUrl||url),name=text(child(n,'title'),300),id=text(child(n,atom?'id':'guid'),1000)||href;
  if(!href||!name||!id||seen.has(id)||seen.has(href))continue;seen.add(id);seen.add(href);
  const date=Date.parse(text(child(n,atom?'published':'pubDate')||child(n,'updated'),100));
  items.push({node:n,article:{id,title:name,url:href,publishedAt:Number.isFinite(date)?new Date(date).toISOString():null}});
 }
 items.sort((a,b)=>(b.article.publishedAt||'').localeCompare(a.article.publishedAt||''));
 const articles=items.map(({article,node})=>{
  const summary=text(child(node,atom?'summary':'description')||child(node,'content')||child(node,'encoded'),1200);
  const content=feedContent(node,atom),imageUrl=feedImage(node,article.url,content);
  return {...article,summary,...(content?{content}:{}),...(imageUrl?{imageUrl}:{})};
 });
 const image=child(channel,'image');
 const rawIcon=atom?text(child(channel,'icon')||child(channel,'logo'),2000):text(image?child(image,'url'):null,2000);
 const iconUrl=rssImageUrl(rawIcon,siteUrl||url);
 return {url,title,siteUrl,...(iconUrl?{iconUrl}:{}),description:text(child(channel,atom?'subtitle':'description'),1200),items:articles,fetchedAt:new Date(now).toISOString()};
}
export async function fetchFeed(source:string,fetcher:(request:Request)=>Promise<Response>=fetch):Promise<RssFeed>{
 const original=feedUrl(source);
 let url=feedUrl(MOVED_FEEDS.get(original)??original),triedFeedPath=false;
 const signal=AbortSignal.timeout(15000);
 try{for(let hop=0;hop<4;hop++){
  const r=await fetcher(new Request(url,{redirect:'manual',headers:{accept:'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9','user-agent':'ReadingRoom-RSS/1.0'},signal}));
  if(r.status>=300&&r.status<400){
   const next=r.headers.get('location');
   await r.body?.cancel();
   if(!next)fail('RSS_UPSTREAM_FAILED',502);
   const redirected=new URL(next,url);
   if(redirected.protocol==='http:')redirected.protocol='https:';
   url=feedUrl(redirected.href);
   continue;
  }
  if(r.status===404||r.status===410){
   await r.body?.cancel();
   const previous=new URL(url);
   // Some publishers retain the domain when moving their root feed from /rss to /feed.
   if(!triedFeedPath&&hop<3&&!previous.search&&/^\/rss\/?$/.test(previous.pathname)){
    triedFeedPath=true;url=feedUrl(new URL('/feed',previous).href);continue;
   }
   fail('RSS_SOURCE_GONE',502);
  }
  if(!r.ok){await r.body?.cancel();fail(r.status===403?'RSS_UPSTREAM_BLOCKED':'RSS_UPSTREAM_FAILED',502,true);}
  if(Number(r.headers.get('content-length'))>MAX_BYTES){await r.body?.cancel();fail('RSS_TOO_LARGE',413);}
  const reader=r.body?.getReader();if(!reader)fail('RSS_INVALID_FEED',422);
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const chunks:string[]=[];
  let size=0;
  try{
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>MAX_BYTES)fail('RSS_TOO_LARGE',413);
    chunks.push(decoder.decode(value,{stream:true}));
   }
   chunks.push(decoder.decode());
  }catch(error){
   await reader.cancel().catch(()=>{});
   throw error;
  }finally{reader.releaseLock();}
  return {...parseFeedXml(chunks.join(''),url),url:source};
 }}catch(e){if(e instanceof DomainError)throw e;fail(signal.aborted?'RSS_TIMEOUT':'RSS_UPSTREAM_FAILED',502,true);}
 fail('RSS_UPSTREAM_FAILED',502,true);
}
export function rssFeedCoordinator(env:Env,url:string){
 return env.READING_COORDINATOR.getByName('rss-feed:'+feedUrl(url)) as unknown as Pick<ReadingCoordinator,'rssPreview'|'rssDigestFeed'|'rssClearCache'|'rssStoredArticle'>;
}
export async function routeRssCacheClear(request:Request,env:Env,ownerId:string){
 if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
 const input=record(await body(request,4096));
 keys(input,['ids']);
 if(!Array.isArray(input.ids)||!input.ids.length||input.ids.length>RSS_CACHE_CLEAR_BATCH||
  input.ids.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)))fail('INVALID_INPUT');
 const ids=[...new Set(input.ids)];
 const rows=await read<{source_url:string|null}>(env.DB,statement(
  "SELECT source_url FROM library_content_items WHERE owner_id=? AND kind='newsletter' AND id IN (SELECT value FROM json_each(?))",
  ownerId,JSON.stringify(ids)
 ));
 if(rows.length!==ids.length)fail('FORBIDDEN',403);
 const urls=new Set(rows.flatMap(row=>row.source_url?[row.source_url]:[]));
 const results=await Promise.allSettled([...urls].map(async url=>rssFeedCoordinator(env,url).rssClearCache()));
 const cleared=results.filter(result=>result.status==='fulfilled').length;
 return json({cleared,failed:results.length-cleared} satisfies RssCacheClearResult);
}
export async function routeRss(request:Request,env:Env,ownerId:string){
 if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
 const input=record(await body(request,4096)),url=feedUrl(input.url);
 keys(input,['url','refresh','before','summaries','cacheOnly']);
 for(const key of ['refresh','summaries','cacheOnly']){
  if(input[key]!==undefined&&typeof input[key]!=='boolean')fail('INVALID_INPUT');
 }
 const options:RssArchivePage={summaries:input.summaries===true,cacheOnly:input.cacheOnly===true};
 if(input.before!==undefined){
  if(!Array.isArray(input.before)||input.before.length!==2||!Number.isSafeInteger(input.before[0])||
   !Number.isSafeInteger(input.before[1])||input.before[1]<1)fail('INVALID_INPUT');
  options.before=[input.before[0],input.before[1]];
 }
 const {days}=await rssSettings(env.DB,ownerId);
 if(days!==null){
  const now=Date.now();
  options.dates=[Math.max(-8640000000000000,now-days*DAY_MS),now];
 }
 const preview=()=>rssFeedCoordinator(env,url).rssPreview(new Request(request.url,{headers:request.headers}),url,input.refresh===true,options);
 const merge=(env as Env & {personalFeed?:(owner:string,url:string,options:RssArchivePage,load:typeof preview)=>Promise<unknown>}).personalFeed;
 return json(merge?await merge(ownerId,url,options,preview):await preview());
}
