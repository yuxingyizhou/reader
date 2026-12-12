import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
const {tables,logins}=JSON.parse(readFileSync('selfhost/sample/test.json','utf8'))
const {book_id,id,sha256}=tables.reader_uploads[0]
const {email,password}=logins[0]
const origin='http://localhost:17840'
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(7000)
 page.on('response',async r=>{
  const path=new URL(r.url()).pathname
  if(path.startsWith('/api/')&&r.status()>=400)console.log(path,path==='/api/rpc'?r.request().postDataJSON().method:'',r.status())
 })
 page.on('pageerror',e=>console.log(e.message.slice(0,90)))
 await page.goto(origin+'/bookshelf/',{waitUntil:'networkidle'})
 await page.getByRole('button',{name:'账户与资料'}).click()
 await page.getByText('我的账户',{exact:true}).first().click()
 await page.locator('input[type=email]').fill(email)
 await page.locator('input[type=password]').fill(password)
 await page.locator('input[type=password]').press('Enter')
 await page.getByText('星河试读',{exact:true}).first().waitFor({timeout:8000})
 console.log('Browser shelf OK')
 await page.goto(origin+'/read/?book='+book_id+'&version='+sha256+'&upload='+id)
 for(let i=0;i<20;i++){
  const resume=page.getByRole('button',{name:'在这里继续'})
  if(await resume.isVisible())await resume.click()
  const use=page.getByRole('button',{name:'使用此版本'}).first()
  if(await use.isVisible()&&await use.isEnabled())await use.click()
  for(const frame of page.frames()){
   if(await frame.getByText('迁移后仍能读到星河。').first().isVisible()){
    console.log('Browser EPUB text visible')
    await page.screenshot({path:'selfhost/sample/reader.png'})
    process.exitCode=0
    break
   }
  }
  if(process.exitCode===0)break
  await page.waitForTimeout(500)
 }
 if(process.exitCode!==0)throw Error('EPUB text not rendered')
} catch(e){
 for(const page of browser.contexts()[0].pages())console.log((await page.locator('body').innerText()).slice(0,480))
 throw e
}finally{await browser.close()}
