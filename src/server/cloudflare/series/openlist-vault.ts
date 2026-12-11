import {fail} from '../errors';

const encoder=new TextEncoder();
const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const decode=(value:string)=>Uint8Array.from(atob(value),character=>character.charCodeAt(0));
const context=(owner:string,origin:string)=>encoder.encode(JSON.stringify(['series-webdav',owner,origin]));

async function key(secret:string){
 const source=await crypto.subtle.importKey('raw',encoder.encode(secret),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({
  name:'HKDF',salt:encoder.encode('reader-series-v1'),info:encoder.encode('webdav-credential'),hash:'SHA-256'
 },source,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

export async function sealOpenList(secret:string,owner:string,origin:string,value:{username:string;password:string}){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(owner,origin)},
  await key(secret),encoder.encode(JSON.stringify(value)));
 return encode(iv)+'.'+encode(new Uint8Array(encrypted));
}

export async function openOpenList(secret:string,owner:string,origin:string,credential:string){
 try{
  const [iv,cipher]=credential.split('.');
  const value=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:context(owner,origin)},
   await key(secret),decode(cipher));
  return JSON.parse(new TextDecoder().decode(value)) as {username:string;password:string};
 }catch{fail('SERIES_RECONNECT',409);}
}
