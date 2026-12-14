import {test} from 'node:test'
import assert from 'node:assert/strict'
import {serverFetch,isPublic} from './network.mjs'

test('long streams do not occupy PDF range connections',async()=>{
 const fetch=serverFetch((req,init)=>init.dispatcher,'short',false,'stream')
 const range=value=>fetch('https://media.example/file',{headers:{Range:value}})
 assert.equal(await range('bytes=0-65535'),'short')
 assert.equal(await range('bytes=0-'),'stream')
 assert.equal(await range('bytes=400-5000000'),'stream')
})

test('rejects non-public socket addresses including mapped IPv4',()=>{
 for(const ip of ['127.0.0.1','169.254.169.254','192.168.0.1','172.16.2.1','10.1.2.3','::1','::ffff:127.0.0.1','fc00::1','fe80::1','100.64.0.1'])assert.equal(isPublic(ip),false,ip)
 assert(isPublic('8.8.8.8'))
 assert(isPublic('2606:4700:4700::1111'))
})
test('new feeds need no registration, redirects are checked at each hop',async()=>{
 const transport={}
 const fetch=serverFetch(async(req,opts)=>{
  assert.equal(opts.dispatcher,transport)
  return opts.redirect
 },transport,false)
 assert.equal(await fetch('https://new.example.com/feed',{redirect:'manual'}),'manual')
 assert.equal(await fetch('https://new.example.com/feed'),'error')
 for(const url of ['https://[::1]/','https://127.1/','https://localhost/','http://new.example.com/'])await assert.rejects(fetch(url),/PRIVATE_DESTINATION/)
 await assert.rejects(fetch('https://open.feishu.cn/',{method:'POST'}),/NOTIFICATIONS_DISABLED/)
})
