import {WebSocketServer} from 'ws'
import {requireRoom} from '../src/server/cloudflare/rooms/rooms.ts'
import {createServer} from 'node:http'
import {Readable} from 'node:stream'
import {DatabaseSync} from 'node:sqlite'
import worker,{AuthRuntime,ReadingCoordinator} from '../src/server/cloudflare/worker.ts'
import {DB,migrate} from './db.mjs'
import {files,FixedLengthStream} from './files.mjs'

globalThis.FixedLengthStream=FixedLengthStream
await migrate()
const {APP_ORIGIN,AUTH_SECRET}=process.env
const env={APP_ORIGIN,AUTH_SECRET,DB,READER_FILES:files,MAIL_ENABLED:'false'}
// Ephemeral abuse counters only. No application data stored here.
const rates=new DatabaseSync(':memory:')
const storage={sql:{exec(sql,...args){const rows=rates.prepare(sql).all(...args);return {toArray:()=>rows}}},transactionSync:fn=>fn()}
const singleton=instance=>({get:()=>instance,idFromName:n=>n})
env.AUTH_RUNTIME=singleton(new AuthRuntime({storage},env))
const ws=new WebSocketServer({noServer:true,maxPayload:1024})
const reading=new ReadingCoordinator({getWebSockets:()=>Array.from(ws.clients)},env)
env.READING_COORDINATOR=singleton(reading)

const routes=/^\/api\/(book-covers\/entries\/[^/]+|music\/netease\/connection|healthz|readyz|session|auth\/(sign-in\/email|sign-in\/anonymous|sign-out)|bookshelf\/config|reader\/(uploads(\/[a-f0-9-]+\/(body|content))?|state|recent|sync)|rpc)$/
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,APP_ORIGIN)
  if(url.origin!==APP_ORIGIN||!routes.test(url.pathname)){res.writeHead(503);res.end();return}
  const headers=new Headers(req.headers)
  headers.set('cf-connecting-ip',headers.get('x-real-ip')||'local')
  const request=new Request(url,{headers,method:req.method,...(['GET','HEAD'].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:'half'})})
  if(url.pathname==='/api/rpc'&&!['bootstrap_profile','list_open_rooms','list_my_rooms','reading_summary','join_book_session','book_room_snapshot','reading_command','finish_book_session','page_turn','my_personal_shelf','get_personal_shelf_entry','shelf_reading_context','prepare_private_epub','my_book_shelf','catalog_books_page','get_book'].includes((await request.clone().json()).method)){
   res.writeHead(503);res.end();return
  }
  const response=await worker.fetch(request,env)
  res.statusCode=response.status
  for(const [key,v] of response.headers)if(key!=='set-cookie')res.setHeader(key,v)
  const cookies=response.headers.getSetCookie()
  if(cookies.length)res.setHeader('set-cookie',cookies)
  if(response.body)Readable.fromWeb(response.body).on('error',()=>res.destroy()).pipe(res)
  else res.end()
 }catch(e){console.error(e.name);res.writeHead(500);res.end()}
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
server.listen(3000)
