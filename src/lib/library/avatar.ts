export const LIBRARY_AVATAR_SIZE=256;

/** Only bounded raster data produced by the profile editor can leave the profile. */
export function libraryAvatar(value:unknown):string|undefined{
 if(typeof value!=='string'||value.length>48000)return;
 const encoded=/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)?.[1];
 if(!encoded)return;
 let bytes:string;
 try{bytes=atob(encoded);}catch{return;}
 if(!bytes.startsWith('\xff\xd8')||!bytes.endsWith('\xff\xd9'))return;
 for(let offset=2;offset+9<bytes.length;){
  if(bytes.charCodeAt(offset)!==255)return;
  const marker=bytes.charCodeAt(offset+1);
  const length=bytes.charCodeAt(offset+2)*256+bytes.charCodeAt(offset+3);
  if(length<2||offset+2+length>bytes.length||marker===0xda)return;
  if(marker===0xc0||marker===0xc2){
   const height=bytes.charCodeAt(offset+5)*256+bytes.charCodeAt(offset+6);
   const width=bytes.charCodeAt(offset+7)*256+bytes.charCodeAt(offset+8);
   if(length>=8&&width===LIBRARY_AVATAR_SIZE&&height===LIBRARY_AVATAR_SIZE)return value;
   return;
  }
  offset+=2+length;
 }
}
