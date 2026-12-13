import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const local='http://localhost:17840'
const {logins}=JSON.parse(readFileSync('selfhost/sample/test.json','utf8'))
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage()
 const {email,password}=logins[0]
 const api=async(path,data)=>{
  const r=await page.request.fetch(local+'/api/'+path,{method:data?'POST':'GET',data,headers:{origin:local},maxRedirects:0})
  const body=await r.json()
  if(!r.ok())throw Error(path+' '+r.status()+' '+body.error?.code)
  return body
 }
 await api('auth/sign-in/email',{email,password})
 async function importCourse(){
  const origin=process.env.DAV_ORIGIN
  const folder=process.env.DAV_FOLDER
  const p=await api('series/preview',{origin,username:process.env.DAV_USER,password:readFileSync(0,'utf8').trim(),folder})
  const conflicts=p.groups.filter(g=>!g.choice)
  console.log('Groups',p.groups.length,'separate',conflicts.length,'changes',p.changed)
  const choices=Object.fromEntries(conflicts.map(g=>[g.key,{split:true}]))
  const {id}=await api('series/import',{previewId:p.id,title:process.env.DAV_TITLE||p.title,author:p.author,choices})
  return id
 }
 const id=process.env.READER_TEST_SERIES||await importCourse()
 assert.match(id,/^[a-f0-9]{32}$/)
 const {chapters}=await api('series/'+id)
 const ch=chapters.find(c=>c.pdf&&c.audio&&c.title.includes('发刊词'))||chapters.find(c=>c.pdf&&c.audio)
 console.log('Chapters',chapters.length,'paired',chapters.filter(c=>c.pdf&&c.audio).length,'PDF',chapters.filter(c=>c.pdf).length,'MP3',chapters.filter(c=>c.audio).length)
 assert.ok(ch,'No chapter with both PDF and MP3')
 const url=local+'/series/?series='+id+'&chapter='+ch.id
 console.log(url)
 if(!process.env.READER_SKIP_RANGES)for(const asset of [ch.pdf,ch.audio]){
  for(const start of [0,asset.bytes-128]){
   const r=await page.request.get(local+asset.url,{headers:{range:'bytes='+start+'-'+(start+127)},maxRedirects:0})
   console.log(asset.kind,r.status(),r.headers()['content-range']||((await r.json()).error?.code))
   assert.equal(r.status(),206)
   assert.equal(r.headers()['content-range'],'bytes '+start+'-'+(start+127)+'/'+asset.bytes)
   assert.equal((await r.body()).length,128)
  }
 }
 page.setDefaultTimeout(25000)
 page.on('response',r=>{if(r.url().includes('/media/')&&r.status()!==206)console.log('browser media',r.status())})
 const second=await browser.newPage()
 const auth=await second.request.post(local+'/api/auth/sign-in/email',{headers:{origin:local},data:{email:logins[1].email,password:logins[1].password}})
 assert.ok(auth.ok())
 for(const asset of [ch.pdf,ch.audio]){
  const denied=await second.request.get(local+asset.url,{headers:{range:'bytes=0-127'},maxRedirects:0})
  assert.equal(denied.status(),404)
 }
 console.log('Second account denied both assets')
 await second.close()
 await page.goto(url)
 const ready=page.waitForFunction(()=>Array.from(document.querySelectorAll('canvas')).some(c=>{
  if(c.width<100||c.height<100)return false
  const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
  return data.some((v,i)=>i%4===0&&v<100&&data[i+3]>200)
 }))
 await page.locator('aside[aria-label="专栏播放器"] button').first().click()
 const playing=page.waitForFunction(()=>{const a=document.querySelector('audio[data-series-audio]');return a&&!a.paused&&a.currentTime>2})
 const result=await Promise.allSettled([ready,playing])
 console.log('PDF',result[0].status,'audio',result[1].status)
 assert.ok(result.every(r=>r.status==='fulfilled'))
 const position=await page.locator('audio[data-series-audio]').evaluate(a=>a.currentTime)
 await page.waitForFunction(t=>document.querySelector('audio[data-series-audio]').currentTime>t+1,position)
 const saved=page.waitForResponse(r=>r.url().endsWith('/'+ch.id+'/progress')&&r.request().method()==='PUT'&&r.request().postDataJSON().kind==='audio'&&r.ok())
 await page.getByRole('button',{name:'暂停专栏'}).click()
 await saved
 const progress=(await api('series/'+id)).chapters.find(row=>row.id===ch.id).audio.progress
 assert.ok(progress.position>position)
 await page.reload()
 await page.locator('aside[aria-label="专栏播放器"] button').first().click()
 await page.waitForFunction(t=>{
  const a=document.querySelector('audio[data-series-audio]')
  return a&&!a.paused&&a.currentTime>=t&&a.currentTime<t+2
 },progress.position,{timeout:12000})
 await page.getByRole('button',{name:'暂停专栏'}).click()
 console.log('Resumed at',progress.position)
}finally{await browser.close()}
