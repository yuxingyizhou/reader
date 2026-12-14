import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {request} from 'node:http'
import assert from 'node:assert/strict'

const random=()=>randomBytes(24).toString('hex')
const project='reader-discovery-'+random().slice(0,12)
const port=Number(process.env.READER_TEST_PORT||17849)
const secret=random(),password=random(),email='admin@outlook.com'
const env={...process.env,DB_PASSWORD:random(),AUTH_SECRET:random(),ADMIN_BOOTSTRAP_SECRET:secret,
 READER_WEB_PORT:String(port),READER_WEB_BIND:'127.0.0.1',NOTIFICATIONS_ENABLED:'0',READER_LAB_FIXTURES:'0'}
function compose(...args){
 execFileSync('docker',['compose','-p',project,'-f','selfhost/compose.yaml',...args],{env,stdio:'inherit'})
}
let id
try{
 for(const [origin,transport] of [['http://192.168.1.20:17840','lan-http'],['http://8.8.8.8:17840','public-http'],['https://reader.example.org','https']]){
  // Traffic always goes to loopback. Model the Host and Origin forwarded by a proxy.
  env.APP_ORIGIN=origin
  env.READER_ALLOW_PUBLIC_HTTP=transport==='public-http'?'1':'0'
  compose('up','-d','--wait')
  let cookie=''
  const host=new URL(origin).host
  function call(path,data,expected=200,extra={}){
   return new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path:'/api/'+path,method:data?'POST':'GET',
     headers:{host,origin,cookie,'content-type':'application/json',...extra}},res=>{
     let raw=''
     res.on('data',chunk=>raw+=chunk)
     res.on('end',()=>{
      try{
       assert.equal(res.statusCode,expected,path+' HTTP '+res.statusCode)
       const cookies=res.headers['set-cookie']||[]
       if(path==='instance')assert.equal(cookies.length,0)
       if(path==='auth/sign-in/email'&&expected===200){
        assert(cookies.some(c=>/HttpOnly/i.test(c)))
        assert.equal(cookies.some(c=>/;\s*Secure/i.test(c)),transport==='https')
       }
       if(cookies.length)cookie=cookies.map(c=>c.split(';')[0]).join('; ')
       resolve(JSON.parse(raw))
      }catch(e){reject(e)}
     })
    })
    req.on('error',reject)
    req.end(data?JSON.stringify(data):undefined)
   })
  }
  const info=await call('instance')
  assert.equal(info.transport,transport)
  assert.equal(info.warning,transport==='https'?null:'CLEARTEXT_HTTP')
  assert.equal(info.origin,origin)
  assert.equal(info.product,'reader')
  assert.equal(info.apiVersion,1)
  assert.match(info.instanceId,/^[a-f0-9-]{36}$/)
  assert.equal(info.setupRequired,!id)
  if(!id){
   id=info.instanceId
   await call('auth/setup',{email,password:'123456',newPassword:password,secret})
  }
  assert.equal(info.instanceId,id)
  assert.equal((await call('instance')).setupRequired,false)
  await call('instance',{},405)
  await call('instance',null,421,{host:'wrong.example'})
  await call('auth/register',{},403,{origin:'https://wrong.example'})
  await call('auth/sign-in/email',{email,password})
  assert.equal((await call('session')).user.email,email)
  assert.deepEqual((await call('series')).items,[])
  await call('auth/sign-out',{})
  console.log(transport,'discovery, origin checks, email login, cookie, session, series and logout OK')
 }
}finally{
 compose('down','--volumes')
}
