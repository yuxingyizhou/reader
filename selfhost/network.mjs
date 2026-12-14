import {lookup} from 'node:dns'
import {isIP} from 'node:net'
import ipaddr from 'ipaddr.js'
import {Agent} from 'undici'

// Validate the actual addresses handed to the socket. Do not resolve twice.
export function publicLookup(host,options,callback){
 lookup(host,{...options,all:true},(err,records)=>{
  if(err)return callback(err)
  const addresses=records.filter(r=>isPublic(r.address))
  if(!addresses.length)return callback(Error('PRIVATE_DESTINATION'))
  if(options.all)return callback(null,addresses)
  callback(null,addresses[0].address,addresses[0].family)
 })
}
export function isPublic(address){
 const ip=ipaddr.parse(address)
 return ip.range()==='unicast'&&(ip.kind()==='ipv4'||ip.match(ipaddr.parse('2000::'),3))
}
export function serverFetch(upstream,dispatcher,notifications,streams=dispatcher){
 return async(input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  // IP literals bypass the connector's lookup hook.
  if(url.protocol!=='https:'||isIP(url.hostname.replace(/^\[|\]$/g,''))||
     url.hostname.endsWith('.local')||url.hostname==='localhost')throw Error('PRIVATE_DESTINATION')
  if(!notifications&&/^(open\.feishu\.cn|open\.larksuite\.com|api\.resend\.com)\.?$/.test(url.hostname)&&request.method==='POST'){
   throw Error('NOTIFICATIONS_DISABLED')
  }
  // Long audio streams must not occupy every connection used for PDF range reads.
  const range=/^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range')||'')
  const long=range&&(!range[2]||Number(range[2])-Number(range[1])>=1048576)
  return upstream(request,{dispatcher:long?streams:dispatcher,redirect:request.redirect==='manual'?'manual':'error'})
 }
}
export function installServerNetwork(){
 const pool=connections=>new Agent({connect:{lookup:publicLookup,timeout:10000},connections,keepAliveTimeout:4000,bodyTimeout:30000})
 globalThis.fetch=serverFetch(globalThis.fetch,pool(4),process.env.NOTIFICATIONS_ENABLED==='1',pool(2))
}
