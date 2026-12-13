// Isolated fixtures. Keep all real third party traffic off during rehearsals.
import {createHmac,createHash} from 'node:crypto'
function pdfSample(){
 const content='BT /F1 24 Tf 50 730 Td (Reader sample) Tj ET\n'
 const objects=['<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  '<< /Length '+content.length+' >>\nstream\n'+content+'endstream',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
 let pdf='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n'
 objects.forEach((body,i)=>{
  xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n'
  pdf+=(i+1)+' 0 obj\n'+body+'\nendobj\n'
 })
 return Buffer.from(pdf+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n')
}
function silentAudio(){
 const bytes=Buffer.alloc(417*480)
 for(let i=0;i<bytes.length;i+=417)bytes.writeUInt32BE(0xfffb9000,i)
 return bytes
}
export function installLabNetwork(env){
 if(process.env.READER_LAB_FIXTURES!=='1'){
  globalThis.fetch=async()=>{throw Error('EXTERNAL_REQUEST_DISABLED')}
  return
 }
 const media={pdf:pdfSample(),mp3:silentAudio()}
 const upstream=globalThis.fetch
 const origins=value=>new Set((value||'').split(',').map(item=>item.trim()).filter(item=>item.startsWith('https://')))
 const feeds=origins(process.env.READER_RSS_URLS)
 const dav=origins(env.SERIES_OPENLIST_ORIGINS)
 const mediaHosts=origins(env.SERIES_MEDIA_REDIRECT_ORIGINS)
 env.SERIES_OPENLIST_ORIGINS=[...dav,'https://dav.reader.test'].join(',')
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init)
  const u=new URL(request.url)
  if(u.origin==='https://reader-feed.example.org'){
   const items=Array.from({length:56},(_,i)=>{
    const link=u.origin+'/post/'+i
    return '<item><title>测试文章 '+i+'</title><link>'+link+'</link><guid>'+link+'</guid><pubDate>'+new Date(Date.now()-i*3600000).toUTCString()+'</pubDate><description>测试摘要</description><content:encoded><![CDATA[<p>隔离正文 '+i+'</p>]]></content:encoded></item>'
   })
   return new Response('<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>测试源</title>'+items.join('')+'</channel></rss>',{headers:{'content-type':'application/rss+xml'}})
  }
  if(u.origin==='https://dav.reader.test'){
   if(request.method==='PROPFIND'){
    const rows=['pdf','mp3'].map(ext=>'<d:response><d:href>/dav/demo/001%20lesson.'+ext+'</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>'+media[ext].length+'</d:getcontentlength></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>')
    return new Response('<d:multistatus xmlns:d="DAV:">'+rows.join('')+'</d:multistatus>',{status:207})
   }
   const [,start,end]=/bytes=(\d+)-(\d+)/.exec(request.headers.get('range'))
   const data=media[u.pathname.split('.').pop()]
   if(!data||+end>=data.length)return new Response(null,{status:416})
   return new Response(data.subarray(+start,+end+1),{status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+data.length,'content-length':String(+end-start+1)}})
  }
  if(u.href==='https://open.feishu.cn/open-apis/bot/v2/hook/reader-local-fixture'){
   const payload=await request.json()
   if(payload.msg_type!=='interactive'||!payload.card||!payload.sign)throw Error('INVALID_TEST_CARD')
   const expected=createHmac('sha256',payload.timestamp+'\nlab').digest('base64')
   if(payload.sign!==expected||Math.abs(Date.now()/1000-Number(payload.timestamp))>300)return Response.json({code:19021})
   const card=JSON.stringify(payload.card)
   console.log('LOCAL_DIGEST_RECEIVED',Buffer.byteLength(card),createHash('sha256').update(card).digest('hex'))
   return Response.json({code:0})
  }
  // Only allow the private series adapter's read operations. Never follow redirects implicitly.
  if(request.redirect==='manual'&&u.protocol==='https:'&&!request.headers.has('cookie')){
   if(feeds.has(u.href)&&request.method==='GET'&&!request.headers.has('authorization')&&
      request.headers.get('user-agent')==='ReadingRoom-RSS/1.0')return upstream(request)
   const range=request.method==='GET'&&/^bytes=\d+-\d+$/.test(request.headers.get('range')||'')
   const auth=request.headers.get('authorization')
   if(dav.has(u.origin)&&u.pathname.startsWith('/dav/')&&auth?.startsWith('Basic ')&&
      (request.method==='PROPFIND'||range))return upstream(request)
   if(mediaHosts.has(u.origin)&&!request.headers.has('authorization')&&range)return upstream(request)
  }
  throw Error('EXTERNAL_REQUEST_DISABLED')
 }
}
