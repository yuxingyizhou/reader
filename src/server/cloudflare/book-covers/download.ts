import {safeCoverUrl} from '../../../lib/bookshelf/urls';
import {fail} from '../errors';
import {coverRedirect} from './redirects';

export const MAX_COVER_BYTES=2*1024*1024;
export function coverMime(bytes:Uint8Array,header:string){
 const mime=header.split(';')[0].trim().toLowerCase();
 const signature=bytes.length>=12&&bytes[0]===137&&String.fromCharCode(...bytes.slice(1,4))==='PNG'&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10?'image/png':
  bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':
  bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'?'image/webp':
  bytes.length>=6&&['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.slice(0,6)))?'image/gif':null;
 if(!signature||mime!==signature&&!['application/octet-stream','binary/octet-stream'].includes(mime))fail('COVER_INVALID');return signature;
}
export async function downloadCover(source:string,fetcher:typeof fetch=fetch){
 let url=safeCoverUrl(source);if(!url)fail('COVER_SOURCE_INVALID');
 const signal=AbortSignal.timeout(45000);
 for(let redirects=0;redirects<=3;redirects++){
  const response=await fetcher(url,{redirect:'manual',credentials:'omit',headers:{accept:'image/jpeg,image/png,image/webp,image/gif'},signal});
  if([301,302,303,307,308].includes(response.status)){
   const location=response.headers.get('location');await response.body?.cancel();
   if(!location||redirects===3)fail('COVER_SOURCE_INVALID');url=coverRedirect(source,url,new URL(location,url).href);if(!url)fail('COVER_SOURCE_INVALID');continue;
  }
  if(!response.ok){await response.body?.cancel();fail(`COVER_HTTP_${response.status}`,502,response.status===429||response.status>=500);}
  if(Number(response.headers.get('content-length'))>MAX_COVER_BYTES){await response.body?.cancel();fail('PAYLOAD_TOO_LARGE',413);}
  const reader=response.body?.getReader();if(!reader)fail('COVER_INVALID');
  let length=0;const chunks:Uint8Array[]=[];
  try{for(;;){signal.throwIfAborted();const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_COVER_BYTES){await reader.cancel();fail('PAYLOAD_TOO_LARGE',413);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return {bytes,mime:coverMime(bytes,response.headers.get('content-type')||'')};
 }
 fail('COVER_DOWNLOAD_FAILED',502,true);
}
