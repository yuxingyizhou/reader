import {test} from 'node:test'
import assert from 'node:assert/strict'
import {transport} from './instance.mjs'
test('private IPv4, HTTPS and local development',()=>{
 for(const ip of ['10.1.2.3','172.16.0.1','172.31.255.254','192.168.1.20'])
  assert.equal(transport('http://'+ip+':17840'),'lan-http')
 assert.equal(transport('https://reader.example.org:8443'),'https')
 assert.equal(transport('http://localhost:17840'),'loopback')
})
test('public HTTP opt-in only covers unicast IPv4 literals',()=>{
 assert.equal(transport('http://8.8.8.8:17840','0.0.0.0',true),'public-http')
 for(const host of ['example.org','0.0.0.0','169.254.169.254','224.1.1.1','127.0.0.2'])
  assert.throws(()=>transport('http://'+host+':17840','0.0.0.0',true))
})
test('reject public HTTP and ambiguous origins',()=>{
 for(const origin of ['http://172.32.0.1','http://172.15.0.1','http://8.8.8.8','http://192.168.1.1.example.org','http://0.0.0.0','https://reader.example.org/api','https://a:b@reader.example.org','http://192.168.1.1:80','http://169.254.1.1','file:///tmp'])
  assert.throws(()=>transport(origin))
 assert.throws(()=>transport('http://localhost:17840','0.0.0.0'))
})
