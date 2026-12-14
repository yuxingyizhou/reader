// Run inside an isolated, disposable API container with a fresh database.
import assert from 'node:assert/strict'
const origin='http://localhost:17840'
const initial='admin@outlook.com',admin='owner@example.test',reader='reader@example.test'
const password='Sample-Only-Password-23',final=password+'!!'
let cookie=''
async function api(path,data,status=200,session=cookie){
 const res=await fetch('http://127.0.0.1:3000/api/'+path,{method:data?'POST':'GET',headers:{origin,cookie:session,'content-type':'application/json'},body:data?JSON.stringify(data):undefined})
 const result=await res.json()
 if(status)assert.equal(res.status,status,path+' '+res.status+' '+result.error?.code)
 if(res.ok&&res.headers.has('set-cookie'))cookie=res.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ')
 return status?result:res.status
}
const signIn='auth/sign-in/email',setup='auth/setup',register='auth/register',toggle='admin/registration'
const config=await api('bookshelf/config')
assert.equal(config.selfHosted,true)
if(process.argv.includes('--restart')){
 assert(!config.setupRequired&&config.registrationEnabled)
 await api(signIn,{email:admin,password:final})
 assert.equal((await api('session')).user.role,'admin')
 await api(signIn,{email:initial,password:'123456'},401,'')
 console.log('Restart OK')
}else{
 assert(config.setupRequired&&!config.registrationEnabled)
 await api(signIn,{email:initial,password:'123456'},401)
 await api(register,{email:reader,password},403)
 await api(setup,{email:initial,password:'bad',newPassword:password},401)
 await api(setup,{email:initial,password:'123456',newPassword:password})
 await api(setup,{email:initial,password:'123456',newPassword:password},409)
 await api(signIn,{email:initial,password})
 const id=(await api('session')).user.id
 console.log('Bootstrap OK')
 await api('admin/users',{email:'created@example.test',password,name:'Reader'},201)
 await api('admin/email',{email:'CREATED@example.test',password},409)
 await api('admin/email',{email:admin,password:'bad'},401)
 await api('admin/email',{email:'temporary@example.test',password})
 await api('admin/email',{email:admin,password})
 assert.equal((await api('session')).user.email,admin)
 await api('auth/change-password',{currentPassword:password,newPassword:password+'!'})
 await api('auth/change-password',{currentPassword:password+'!',newPassword:final})
 await api(signIn,{email:admin,password:final},200,'')
 assert.equal((await api('session')).user.id,id)
 console.log('Admin changes OK')
 await api(toggle,{enabled:true})
 const results=await Promise.all([reader,reader.toUpperCase()].map(email=>api(register,{email,password,role:'admin'},0,'')))
 assert.deepEqual(results.sort(),[201,409])
 await api(register,{email:admin,password},409,'')
 await api(toggle,{enabled:false})
 await api(register,{email:'closed@example.test',password},403,'')
 await api(toggle,{enabled:true})
 await api(signIn,{email:reader,password},200,'')
 assert.equal((await api('session')).user.role,'user')
 await api(toggle,{enabled:false},403)
 await api('admin/email',{email:'other@example.test',password},403)
 await api(signIn,{email:'created@example.test',password},200,'')
 console.log('Registration and admin-created login OK')
}
