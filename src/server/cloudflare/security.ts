import type {Env} from './env';
import {fail} from './errors';
export function assertOrigin(request:Request,env:Env){
 const origin=request.headers.get('origin');
 if(origin!==env.APP_ORIGIN)fail('ORIGIN_REJECTED',403);
}
export async function body<T>(request:Request,max=65536):Promise<T>{
 if(Number(request.headers.get('content-length'))>max)fail('PAYLOAD_TOO_LARGE',413);
 const reader=request.body?.getReader();if(!reader)fail('INVALID_INPUT');
 let bytes=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max){await reader.cancel();fail('PAYLOAD_TOO_LARGE',413);}chunks.push(value);}}
 finally{reader.releaseLock();}
 const all=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}catch{fail('INVALID_INPUT');}
}
