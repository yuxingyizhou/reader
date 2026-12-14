import {WebSocketServer} from 'ws'
import {requireRoom} from '../src/server/cloudflare/rooms/rooms.ts'
import {createServer} from 'node:http'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {DatabaseSync} from 'node:sqlite'
import worker,{AuthRuntime,ReadingCoordinator} from '../src/server/cloudflare/worker.ts'
import {initMusic,musicEnv,adminMusic} from './music.mjs'
import {accountRoutes,initAccounts} from './accounts.mjs'
import {startJobs} from './jobs.mjs'
import {FeedArchive} from './feeds.mjs'
import {installServerNetwork} from './network.mjs'
import {installLabNetwork} from './lab.mjs'
import {DB,migrate} from './db.mjs'
import {files,FixedLengthStream} from './files.mjs'

globalThis.FixedLengthStream=FixedLengthStream
await migrate()
const {APP_ORIGIN,AUTH_SECRET}=process.env
const env={APP_ORIGIN,AUTH_SECRET,DB,READER_FILES:files,MAIL_ENABLED:process.env.NOTIFICATIONS_ENABLED==='1'&&process.env.RESEND_API_KEY?'true':'false',
 ADMIN_BOOTSTRAP_SECRET:process.env.ADMIN_BOOTSTRAP_SECRET,
 RESEND_API_KEY:process.env.RESEND_API_KEY,EMAIL_FROM:process.env.EMAIL_FROM,
 WEREAD_IMPORT_ENABLED:process.env.WEREAD_IMPORT_ENABLED,ISBN_JISU_APPCODE:process.env.ISBN_JISU_APPCODE,
 SERIES_OPENLIST_ORIGINS:process.env.SERIES_OPENLIST_ORIGINS,
 SERIES_MEDIA_REDIRECT_ORIGINS:process.env.SERIES_MEDIA_REDIRECT_ORIGINS,
 JEV_CREDENTIAL_KEY:process.env.JEV_CREDENTIAL_KEY,BOOK_ORGANIZER_HOSTS:process.env.BOOK_ORGANIZER_HOSTS}
if(process.env.READER_LAB_FIXTURES==='1')installLabNetwork(env)
else installServerNetwork()
// Ephemeral abuse counters only. No application data stored here.
const rates=new DatabaseSync(':memory:')
const storage={sql:{exec(sql,...args){const rows=rates.prepare(sql).all(...args);return {toArray:()=>rows}}},transactionSync:fn=>fn()}
const singleton=instance=>({get:()=>instance,idFromName:n=>n})
env.AUTH_RUNTIME=singleton(new AuthRuntime({storage},env))
const accounts=process.env.READER_LAB_FIXTURES==='1'?null:accountRoutes(env,storage)
if(accounts){await initAccounts();await initMusic()}
const ws=new WebSocketServer({noServer:true,maxPayload:1024})
const reading=new ReadingCoordinator({getWebSockets:()=>Array.from(ws.clients)},env)
class FeedCoordinator extends ReadingCoordinator{
 constructor(name){super({},env);this.feed=new FeedArchive(name)}
 async archive(){return this.feed}
}
const feeds=new Map()
env.READING_COORDINATOR={...singleton(reading),getByName(name){
 if(!name.startsWith('rss-feed:'))throw Error('Invalid feed')
 const instance=feeds.get(name)??new FeedCoordinator(name)
 feeds.delete(name)
 feeds.set(name,instance)
 if(feeds.size>1024)feeds.delete(feeds.keys().next().value)
 return instance
}}
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,APP_ORIGIN)
  if(url.origin!==APP_ORIGIN||!url.pathname.startsWith('/api/')||url.pathname.startsWith('/api/ws/')){res.writeHead(503);res.end();return}
  const headers=new Headers(req.headers)
  headers.set('cf-connecting-ip',headers.get('x-real-ip')||'local')
  // Release the upstream socket when the reader seeks, switches lessons or closes.
  const client=new AbortController()
  res.once('close',()=>{if(!res.writableFinished)client.abort()})
  const request=new Request(url,{headers,signal:client.signal,method:req.method,...(['GET','HEAD'].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:'half'})})
  const response=accounts&&url.pathname==='/api/admin/music'?await adminMusic(request,env):
   await accounts?.(request)??await worker.fetch(request,accounts&&url.pathname.startsWith('/api/music/netease/')?await musicEnv(env):env)
  res.statusCode=response.status
  for(const [key,v] of response.headers)if(key!=='set-cookie')res.setHeader(key,v)
  if(response.status===206&&response.headers.get('content-type')==='application/pdf'&&url.pathname.endsWith('/media/pdf')){
   // Some local download managers consume the PDF response and return 204 to fetch.
   // An authenticated, bounded retry can request the same bytes in a JSON envelope.
   if(req.method==='GET'&&headers.get('accept')==='application/vnd.reader.chunk+json'){
    const size=Number(response.headers.get('content-length'))
    res.removeHeader('content-range')
    res.removeHeader('content-length')
    if(!(size>0&&size<=65536)){
     await response.body?.cancel()
     res.writeHead(413).end()
     return
    }
    const data=Buffer.from(await response.arrayBuffer())
    if(data.length!==size)throw Error('Incomplete range')
    res.writeHead(200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({data:data.toString('base64')}))
    return
   }
   res.setHeader('Content-Disposition','inline; filename="page.bin"')
   res.setHeader('Content-Type','application/octet-stream')
  }
  const cookies=response.headers.getSetCookie()
  if(cookies.length)res.setHeader('set-cookie',cookies)
  if(response.body)await pipeline(Readable.fromWeb(response.body),res,{signal:client.signal})
  else res.end()
 }catch(e){
  if(res.destroyed)return
  console.error(e.name)
  if(res.headersSent)res.destroy()
  else res.writeHead(500).end()
 }
})
server.on('upgrade',async(req,socket,head)=>{
 socket.on('error',()=>socket.destroy())
 try{
  const url=new URL(req.url,APP_ORIGIN)
  const m=url.pathname.match(/^\/api\/ws\/rooms\/([a-f0-9-]{36})$/)
  if(!m||req.headers.origin!==APP_ORIGIN)return socket.destroy()
  const actor=await env.AUTH_RUNTIME.get().resolveActor(new Request(url,{headers:req.headers}))
  if(!actor)return socket.destroy()
  const room=await requireRoom(DB,actor,m[1],url.searchParams.get('invite'))
  ws.handleUpgrade(req,socket,head,client=>{
   client.deserializeAttachment=()=>({roomId:room.id,sessionId:actor.sessionId,permissionVersion:room.permission_version})
   client.on('error',()=>client.terminate())
   client.on('message',data=>reading.webSocketMessage(client,data).catch(()=>client.close(1011)))
  })
 }catch{socket.destroy()}
})
server.listen(3000,()=>startJobs(env))
