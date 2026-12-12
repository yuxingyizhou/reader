import {link,rename,unlink,stat,writeFile} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {Readable} from 'node:stream'
import {createHash,randomUUID} from 'node:crypto'
export const digest=data=>createHash('sha256').update(data).digest('hex')
function path(key){
 if(!/^(epub|covers)\/[a-zA-Z0-9.:_/-]+$/.test(key)||key.split('/').some(s=>!s||s.startsWith('.')))throw Error('INVALID_KEY')
 return '/data/'+digest(key)
}
export const files={
 async put(key,value,options={}){
  const dest=path(key),tmp=dest+'.'+randomUUID()
  const data=value instanceof ReadableStream?Buffer.from(await new Response(value).arrayBuffer()):Buffer.from(value)
  if(options.sha256&&digest(data)!==options.sha256)throw Error('HASH_MISMATCH')
  try{
   await writeFile(tmp,data,{flag:'wx',mode:0o600})
   if(options.onlyIf)await link(tmp,dest)
   else await rename(tmp,dest)
   return {key,size:data.length}
  }finally{await unlink(tmp).catch(()=>{})}
 },
 async get(key,{range,onlyIf}={}){
  const file=path(key)
  const s=await stat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!s)return null
  const start=range?.offset??0,end=Math.min(s.size,start+(range?.length??s.size))-1
  const stream=()=>Readable.toWeb(createReadStream(file,{start,end}))
  const httpEtag='"'+digest(key)+'"'
  if(onlyIf?.get('if-none-match')===httpEtag)return {httpEtag}
  return {httpEtag,size:s.size,get body(){return stream()},arrayBuffer:()=>new Response(stream()).arrayBuffer()}
 },
 async delete(key){await unlink(path(key)).catch(e=>{if(e.code!=='ENOENT')throw e})}
}
export class FixedLengthStream extends TransformStream{
 constructor(size){
  let remaining=size
  super({transform(chunk,c){remaining-=chunk.byteLength;if(remaining<0)throw Error('SIZE');c.enqueue(chunk)},
   flush(){if(remaining)throw Error('SIZE')}})
 }
}
