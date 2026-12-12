import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'msedge'})
try{
 for(const selector of ['.hero-enter','.solo-link']){
 const page=await browser.newPage()
 await page.goto('http://127.0.0.1:17840/',{waitUntil:'networkidle'})
 await page.locator(selector).click({timeout:5000})
 if(new URL(page.url()).hostname!=='localhost')throw Error('Unexpected origin')
 await page.getByText(selector==='.hero-enter'?'开放的书房':'这次，读哪一本？',{exact:true}).first().waitFor({timeout:10000})
 console.log('PASS guest',selector)
 await page.close()
 }
}finally{await browser.close()}
