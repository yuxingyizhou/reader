import {fail} from '../../errors';
type CryptoEnv={AUTH_SECRET:string;APP_ORIGIN:string;JEV_CREDENTIAL_KEY?:string};
const encoder=new TextEncoder();
function dedicated(env:CryptoEnv){try{const bytes=Uint8Array.from(atob(env.JEV_CREDENTIAL_KEY||''),c=>c.charCodeAt(0));return bytes.length===32?bytes:null;}catch{return null;}}
export function encryptionReady(env:CryptoEnv){return env.JEV_CREDENTIAL_KEY!==undefined?!!dedicated(env):env.AUTH_SECRET.length>=32;}
async function key(env:CryptoEnv,mode:'dedicated'|'derived'){
 if(mode==='dedicated'){const bytes=dedicated(env);if(!bytes)fail('JEV_ENCRYPTION_UNAVAILABLE',503);return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}
 if(env.AUTH_SECRET.length<32)fail('JEV_ENCRYPTION_UNAVAILABLE',503);
 const base=await crypto.subtle.importKey('raw',encoder.encode(env.AUTH_SECRET),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(env.APP_ORIGIN),info:encoder.encode('library-jev-v1')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
const encode=(v:Uint8Array)=>btoa(String.fromCharCode(...v));
const decode=(v:string)=>Uint8Array.from(atob(v),c=>c.charCodeAt(0));
export async function encryptJevKey(env:CryptoEnv,owner:string,value:string){if(!encryptionReady(env))fail('JEV_ENCRYPTION_UNAVAILABLE',503);const mode=dedicated(env)?'dedicated':'derived',iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('library-jev-v1:'+owner)},await key(env,mode),encoder.encode(value));return JSON.stringify({v:1,mode,iv:encode(iv),cipher:encode(new Uint8Array(cipher))});}
export async function decryptJevKey(env:CryptoEnv,owner:string,envelope:string){try{const v=JSON.parse(envelope);if(v.v!==1||!['dedicated','derived'].includes(v.mode))throw Error();return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(v.iv),additionalData:encoder.encode('library-jev-v1:'+owner)},await key(env,v.mode),decode(v.cipher)));}catch{fail('JEV_ENCRYPTION_UNAVAILABLE',503);}}
