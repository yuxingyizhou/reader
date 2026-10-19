import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
export async function readerBrowser(html){
 const vite=await createServer({configFile:false,root:process.cwd(),server:{host:'127.0.0.1',port:0},esbuild:{jsx:'automatic'},resolve:{alias:{'@':process.cwd()+'/src'}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','@react-three/fiber','three','@zip.js/zip.js','dompurify','css-tree','epubjs','page-flip/dist/js/page-flip.module.js']},plugins:[{name:'reader-fixture',configureServer(server){server.middlewares.use(async(req,res,next)=>{if(!req.url?.startsWith('/reader-fixture'))return next();try{res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml('/reader-fixture',html));}catch(e){next(e);}});}}]});
 await mkdir('artifacts',{recursive:true});await vite.listen();
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000},hasTouch:process.env.READER_TEST_TOUCH==='true'});page.on('pageerror',e=>console.error('Fixture error: '+e.message));await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/reader-fixture',{waitUntil:'networkidle'});
 return {page,browser,base:'http://127.0.0.1:'+vite.httpServer.address().port,close:async()=>{await browser.close();await vite.close();}};
}
