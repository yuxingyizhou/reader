import {DOMParser,type Element as XmlElement} from '@xmldom/xmldom';
import type {RssFeed,FeedArticle} from '../../../lib/library/rss';
import {fail,json,DomainError} from '../errors';
import {coordinator} from '../auth';
import {body} from '../security';
import type {Env} from '../env';
const MAX_BYTES=2*1024*1024;
export function feedUrl(value:unknown){
 if(typeof value!=='string'||value.length>2000)fail('RSS_INVALID_URL');
 let u:URL;try{u=new URL(value);}catch{fail('RSS_INVALID_URL');}
 const host=u.hostname.toLowerCase();
 if(u.protocol!=='https:'||u.username||u.password||u.port||!host.includes('.')||host.includes(':')||/^\d+(\.\d+)*$/.test(host)||/(^|\.)(localhost|local|internal|lan|home|test|invalid|example|onion)\.?$/.test(host)||host.endsWith('.'))fail('RSS_INVALID_URL');
 u.hash='';return u.href;
}
function child(node:XmlElement,name:string){for(let i=0;i<node.childNodes.length;i++){const n=node.childNodes.item(i);if(n?.nodeType===1&&(n as XmlElement).localName===name)return n as XmlElement;}return null;}
function text(node:XmlElement|null,max:number){return (node?.textContent||'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function link(value:string,base:string){if(!value.trim())return null;try{const u=new URL(value,base);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function parseFeed(xml:string,url:string,now=Date.now()):RssFeed{
 if(!xml||new TextEncoder().encode(xml).length>MAX_BYTES||/<!DOCTYPE|<!ENTITY/i.test(xml))fail('RSS_INVALID_FEED',422);
 let root:XmlElement;try{const doc=new DOMParser({onError:()=>{throw Error('XML');}}).parseFromString(xml,'application/xml');root=doc.documentElement!;}catch{fail('RSS_INVALID_FEED',422);}
 const atom=root?.localName==='feed',channel=atom?root:root?.localName==='rss'?child(root,'channel'):null;if(!channel)fail('RSS_INVALID_FEED',422);
 const atomLink=(n:XmlElement)=>{for(let i=0;i<n.childNodes.length;i++){const c=n.childNodes.item(i) as XmlElement;if(c?.nodeType===1&&c.localName==='link'&&(!c.getAttribute('rel')||c.getAttribute('rel')==='alternate'))return c.getAttribute('href')||'';}return '';};
 const title=text(child(channel,'title'),300)||new URL(url).hostname,siteUrl=link(atom?atomLink(channel):text(child(channel,'link'),2000),url);
 const items:FeedArticle[]=[],seen=new Set<string>();
 for(let i=0;i<channel.childNodes.length;i++){
  const n=channel.childNodes.item(i) as XmlElement;if(n?.nodeType!==1||n.localName!==(atom?'entry':'item'))continue;
  const href=link(atom?atomLink(n):text(child(n,'link'),2000),siteUrl||url),name=text(child(n,'title'),300),id=text(child(n,atom?'id':'guid'),1000)||href;
  if(!href||!name||!id||seen.has(id)||seen.has(href))continue;seen.add(id);seen.add(href);
  const date=Date.parse(text(child(n,atom?'published':'pubDate')||child(n,'updated'),100));
  items.push({id,title:name,url:href,publishedAt:Number.isFinite(date)?new Date(date).toISOString():null,summary:text(child(n,atom?'summary':'description')||child(n,'content')||child(n,'encoded'),1200)});
 }
 items.sort((a,b)=>(b.publishedAt||'').localeCompare(a.publishedAt||''));
 return {url,title,siteUrl,description:text(child(channel,atom?'subtitle':'description'),1200),items:items.slice(0,50),fetchedAt:new Date(now).toISOString()};
}
export async function fetchFeed(source:string,fetcher:(request:Request)=>Promise<Response>=fetch):Promise<RssFeed>{
 let url=feedUrl(source);const signal=AbortSignal.timeout(15000);
 try{for(let hop=0;hop<4;hop++){
  const r=await fetcher(new Request(url,{redirect:'manual',headers:{accept:'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9','user-agent':'ReadingRoom-RSS/1.0'},signal}));
  if(r.status>=300&&r.status<400){const next=r.headers.get('location');await r.body?.cancel();if(!next)fail('RSS_UPSTREAM_FAILED',502);url=feedUrl(new URL(next,url).href);continue;}
  if(!r.ok){await r.body?.cancel();fail(r.status===403?'RSS_UPSTREAM_BLOCKED':'RSS_UPSTREAM_FAILED',502,true);}
  if(Number(r.headers.get('content-length'))>MAX_BYTES){await r.body?.cancel();fail('RSS_TOO_LARGE',413);}
  const reader=r.body?.getReader();if(!reader)fail('RSS_INVALID_FEED',422);let size=0;const chunks:Uint8Array[]=[];
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();fail('RSS_TOO_LARGE',413);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const result=parseFeed(new TextDecoder('utf-8',{fatal:true}).decode(bytes),url);return {...result,url:source};
 }}catch(e){if(e instanceof DomainError)throw e;fail(signal.aborted?'RSS_TIMEOUT':'RSS_UPSTREAM_FAILED',502,true);}
 fail('RSS_UPSTREAM_FAILED',502,true);
}
export async function routeRss(request:Request,env:Env){
 if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
 const input=await body<{url?:unknown}>(request,4096),url=feedUrl(input.url);
 await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),'rss.reserve','',{});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url)))).map(n=>n.toString(16).padStart(2,'0')).join('');
 const key=new Request(new URL(`/__rss_cache/${hash}`,env.APP_ORIGIN)),cache=typeof caches!=='undefined'?(caches as unknown as {default:Cache}).default:null;
 const cached=await cache?.match(key);if(cached)return json(await cached.json());
 const feed=await coordinator(env).rssPreview(new Request(request.url,{headers:request.headers}),url);
 if(cache)await cache.put(key,new Response(JSON.stringify(feed),{headers:{'content-type':'application/json','cache-control':'public,max-age=600'}})).catch(()=>{});
 return json(feed);
}
