import test from 'node:test'
import assert from 'node:assert/strict'
import {installLabNetwork} from './lab.mjs'

test('OpenList fixture network isolates credentials, hosts and methods',async t=>{
 const original=globalThis.fetch
 const savedUrls=process.env.READER_RSS_URLS
 const feed='https://feeds.example.org/news.xml'
 process.env.READER_RSS_URLS=feed
 const fixtures=process.env.READER_LAB_FIXTURES
 t.after(()=>{
  globalThis.fetch=original
  if(savedUrls===undefined)delete process.env.READER_RSS_URLS
  else process.env.READER_RSS_URLS=savedUrls
  if(fixtures===undefined)delete process.env.READER_LAB_FIXTURES
  else process.env.READER_LAB_FIXTURES=fixtures
 })
 process.env.READER_LAB_FIXTURES='1'
 const dav='https://books.example.org',media='https://media.example.org'
 const sent=[]
 globalThis.fetch=async request=>{sent.push(request);return new Response(null,{status:206})}
 installLabNetwork({SERIES_OPENLIST_ORIGINS:dav,SERIES_MEDIA_REDIRECT_ORIGINS:media})
 const range={range:'bytes=0-99'}
 const headers={...range,authorization:'Basic test'}
 const manual={redirect:'manual'}
 await fetch(dav+'/dav/',{...manual,headers,method:'PROPFIND'})
 await fetch(dav+'/dav/book.pdf',{...manual,headers})
 await fetch(media+'/file',{...manual,headers:range})
 const rss={'user-agent':'ReadingRoom-RSS/1.0'}
 await fetch(feed,{...manual,headers:rss})
 for(const [url,init] of [
  [feed+'?other',{headers:rss}],
  [feed,{headers:{...rss,authorization:'Basic test'}}],
  [feed,{headers:rss,method:'POST'}],
  [feed,{headers:rss,redirect:'follow'}],
  [media+'/file',{headers}],
  [media+'/file',{headers:{...range,cookie:'session=test'}}],
  [dav+'/dav/',{method:'DELETE',headers}],
  [dav+'/other',{headers}],
  [dav+'/dav/',{headers,redirect:'follow'}],
  ['https://blocked.example.org/file',{headers:range}],
  ['https://open.feishu.cn/open-apis/bot/v2/hook/other',{method:'POST'}]
 ])await assert.rejects(fetch(url,{...manual,...init}),/EXTERNAL_REQUEST_DISABLED/)
 assert.equal(sent.length,4)
 assert.equal(sent[2].headers.has('authorization'),false)
})
