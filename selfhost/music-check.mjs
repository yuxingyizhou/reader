// Run in the disposable accounts-check container after the account tests.
import assert from 'node:assert/strict'
const origin='http://localhost:17840'
let cookie=''
async function call(path,data,status=200){
 const r=await fetch('http://127.0.0.1:3000/api/'+path,{method:data?'POST':'GET',headers:{cookie,origin,'content-type':'application/json'},body:data?JSON.stringify(data):undefined})
 const result=await r.json()
 assert.equal(r.status,status,path+' '+r.status+' '+result.error?.code)
 if(r.headers.has('set-cookie'))cookie=r.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
 return result
}
const path='admin/music',login='auth/sign-in/email',password='Sample-Only-Password-23'
await call(path,undefined,403)
await call(login,{email:'reader@example.test',password})
await call(path,undefined,403)
await call(path,{base:'',enabled:false},403)
cookie=''
await call(login,{email:'owner@example.test',password:password+'!!'})
const initial=await call(path)
assert.deepEqual(initial,{base:'',enabled:true,revision:0})
assert.equal((await call('music/netease/connection')).configurationError,'MUSIC_API_BASE_MISSING')
for(const base of ['http://example.com','https://127.0.0.1','https://user:pass@example.com/','https://example.com/?key=1']){
 const r=await fetch('http://127.0.0.1:3000/api/admin/music',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({...initial,base})})
 assert.equal((await r.json()).error.code,'MUSIC_API_BASE_INVALID')
}
// Only DNS is exercised. Do not send reader traffic to this placeholder.
const active=await call(path,{...initial,base:'https://example.com/api/',enabled:true})
assert.equal(active.base,'https://example.com/api')
assert.deepEqual(await call(path),active)
assert.equal((await call('music/netease/connection')).enabled,true)
await call(path,initial,409)
await call(path,{...active,base:'',enabled:false},409)
await call(path,{...active,base:'',enabled:false,confirm:true})
assert.equal((await call('music/netease/connection')).enabled,false)
console.log('Admin music access, validation, persistence, activation and replacement OK')
