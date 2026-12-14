import {it,expect} from 'vitest';
import {parseFeed,feedUrl,fetchFeed} from '../../src/server/cloudflare/library/rss/rss';
import {RSS_BODY_LIMIT,RSS_FEED_MAX_MIB} from '../../src/lib/library/rss';
const rss=`<rss version="2.0"><channel><title>OpenAI News</title><link>https://openai.com/news/</link><item><guid>a</guid><title>A &amp; B</title><link>https://openai.com/index/a/</link><description><![CDATA[<p>Hello <b>world</b></p>]]></description><pubDate>Tue, 01 Dec 2026 01:00:00 GMT</pubDate></item><item><guid>a</guid><title>duplicate</title><link>https://openai.com/index/a/</link></item></channel></rss>`;
it('keeps syndication body and image metadata separate from the compact summary',()=>{
 const body='<h2 id="one">第一节</h2><p>正文</p><img src="/post-cover.jpg"/>';
 const feed=parseFeed(`<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>示例新闻</title><image><url>https://example.org/icon.png</url></image><item><guid>1</guid><title>一篇文章</title><link>https://example.org/news/1</link><description>摘要</description><content:encoded><![CDATA[${body}]]></content:encoded></item></channel></rss>`,'https://example.org/feed');
 expect(feed.iconUrl).toBe('https://example.org/icon.png');
 expect(feed.items[0]).toMatchObject({summary:'摘要',content:{format:'html',value:body},imageUrl:'https://example.org/post-cover.jpg'});
});
it('keeps entries beyond the first fifty and sorts them by publication date',()=>{const items=Array.from({length:55},(_,i)=>`<item><guid>${i}</guid><title>Post ${i}</title><link>https://example.org/${i}</link><pubDate>${new Date(Date.UTC(2026,0,i+1)).toISOString()}</pubDate></item>`).join('');const f=parseFeed(`<rss><channel><title>Feed</title>${items}</channel></rss>`,'https://example.org/rss');expect(f.items).toHaveLength(55);expect(f.items[0].id).toBe('54');expect(f.items.at(-1)?.id).toBe('0');});
it('parses RSS as bounded plain text, decodes entities and deduplicates articles',()=>{const f=parseFeed(rss,'https://openai.com/news/rss.xml');expect(f.title).toBe('OpenAI News');expect(f.items).toEqual([{id:'a',title:'A & B',url:'https://openai.com/index/a/',summary:'Hello world',publishedAt:'2026-12-01T01:00:00.000Z'}]);});
it('supports Atom namespaces and resolves relative links, excluding unsafe article links',()=>{const f=parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><id>1</id><title>Entry</title><link href="/post"/><summary>摘要</summary><updated>2026-12-01T01:00:00Z</updated></entry><entry><title>Bad</title><link href="javascript:alert(1)"/></entry></feed>`,'https://example.org/feed');expect(f.items).toHaveLength(1);expect(f.items[0]).toMatchObject({url:'https://example.org/post',summary:'摘要'});});
it('accepts an upstream replacement character in otherwise valid XML',()=>{
 const feed=parseFeed(rss.replace('A &amp; B','A \uFFFD B'),'https://example.org/feed');
 expect(feed.items[0].title).toBe('A \uFFFD B');
});
it('follows old HTTP redirects only over verified public HTTPS addresses',async()=>{
 const seen:string[]=[];
 const source='https://old.example.org/feed';
 const feed=await fetchFeed(source,async request=>{
  seen.push(request.url);
  return request.url===source?new Response(null,{status:301,headers:{location:'http://new.example.org/feed'}}):new Response(rss);
 });
 expect(seen).toEqual([source,'https://new.example.org/feed']);
 expect(feed.url).toBe(source);
 await expect(fetchFeed(source,async()=>new Response(null,{status:301,headers:{location:'http://127.0.0.1/feed'}}))).rejects.toThrow('RSS_INVALID_URL');
});
it('tries the same host feed when a legacy /rss address has moved',async()=>{
 const seen:string[]=[];
 const source='https://example.org/rss';
 const actual=await fetchFeed(source,async request=>{
  seen.push(request.url);
  return request.url===source?new Response(null,{status:404}):new Response(rss);
 });
 expect(seen).toEqual([source,'https://example.org/feed']);
 expect(actual.url).toBe(source);
 await expect(fetchFeed(source,async()=>new Response(null,{status:404}))).rejects.toThrow('RSS_SOURCE_GONE');
});
it('uses the publisher’s current Dwarkesh feed without changing the saved source identity',async()=>{
 const saved='https://www.dwarkeshpatel.com/feed';
 const feed=await fetchFeed(saved,async request=>{
  expect(request.url).toBe('https://www.dwarkesh.com/feed');
  return new Response(rss);
 });
 expect(feed.url).toBe(saved);
});
it('rejects HTML, malformed XML, external entities and nonpublic endpoints',()=>{for(const s of ['<html><title>No</title></html>','<rss><channel></rss>','<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///secret">]><rss/>'])expect(()=>parseFeed(s,'https://example.org/rss')).toThrow();for(const url of ['http://example.org/rss','https://127.0.0.1','https://2130706433','https://[::1]','https://example.local/rss','https://a:b@example.org','https://example.org:444/rss'])expect(()=>feedUrl(url)).toThrow();});
it('does not forward credentials and rejects redirects into private endpoints',async()=>{const seen:Request[]=[];await expect(fetchFeed('https://example.org/feed',async input=>{const r=new Request(input);seen.push(r);return new Response('',{status:302,headers:{location:'https://127.0.0.1/secret'}});})).rejects.toThrow();expect(seen).toHaveLength(1);expect(seen[0].headers.has('cookie')).toBe(false);expect(seen[0].headers.has('authorization')).toBe(false);});
it('rejects oversized responses and reports upstream failures',async()=>{await expect(fetchFeed('https://example.org/feed',async()=>new Response('x',{headers:{'content-length':'99999999'}}))).rejects.toThrow();await expect(fetchFeed('https://example.org/feed',async()=>new Response('denied',{status:403}))).rejects.toThrow('RSS_UPSTREAM_BLOCKED');});

it('reads feeds over 2 MiB without keeping oversized article bodies',async()=>{
 const start='<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>大订阅</title>';
 const largeArticle='<item><title>正文</title><link>https://example.org/post</link><description>摘要</description><content:encoded><![CDATA['+'文'.repeat(900_000)+']]></content:encoded></item>';
 const bytes=new TextEncoder().encode(start+largeArticle+'</channel></rss>');
 const split=new TextEncoder().encode(start.slice(0,start.indexOf('大'))).length+1;
 const stream=new ReadableStream({
  start(controller){controller.enqueue(bytes.subarray(0,split));controller.enqueue(bytes.subarray(split));controller.close();}
 });
 const feed=await fetchFeed('https://example.org/feed',async()=>new Response(stream));
 expect(feed.title).toBe('大订阅');
 expect(feed.items[0]).toMatchObject({title:'正文',summary:'摘要',content:{truncated:true}});
 expect(feed.items[0].content?.value.length).toBe(RSS_BODY_LIMIT);
});

it('cancels a response that exceeds the feed limit without a content-length header',async()=>{
 const chunk=new Uint8Array(1024*1024).fill(32);
 let cancelled=false;
 let chunks=RSS_FEED_MAX_MIB+2;
 const stream=new ReadableStream({
  pull(controller){if(chunks-- > 0)controller.enqueue(chunk);else controller.close();},
  cancel(){cancelled=true;}
 });
 await expect(fetchFeed('https://example.org/feed',async()=>new Response(stream))).rejects.toThrow('RSS_TOO_LARGE');
 expect(cancelled).toBe(true);
});

it('preserves bare ampersands without accepting entity declarations',()=>{
 const url='https://example.org/rss';
 expect(parseFeed(rss.replace('A &amp; B','AT&T searchlight'),url).items[0].title).toBe('AT&T searchlight');
 expect(()=>parseFeed('<!DOCTYPE rss [<!ENTITY x "test">]>'+rss,url)).toThrow();
});
