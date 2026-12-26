// Bounded container checks before a private upload is committed.
export async function verifyDocument(format,bytes,read){
 const invalid=()=>{throw Error('INVALID_BOOK')}
 if(bytes<80)invalid()
 const head=await read(0,Math.min(bytes,1024))
 if(format==='pdf'){
  if(!head.subarray(0,5).equals(Buffer.from('%PDF-')))invalid()
  const size=Math.min(bytes,4096)
  if(!(await read(bytes-size,size)).includes('%%EOF'))invalid()
  return
 }
 if(format!=='mobi'||head.toString('ascii',60,68)!=='BOOKMOBI')invalid()
 const count=head.readUInt16BE(76)
 if(count<2||78+count*8>bytes)invalid()
 const table=await read(78,count*8)
 let prev=78+count*8
 for(let i=0;i<count;i++){
  const start=table.readUInt32BE(i*8)
  if(start<prev||start>bytes)invalid()
  prev=start
 }
 const start=table.readUInt32BE(0)
 if(table.readUInt32BE(8)-start<116)invalid()
 const h=await read(start,116)
 if(![1,2].includes(h.readUInt16BE(0))||h.readUInt16BE(12)!==0||h.toString('ascii',16,20)!=='MOBI'||
  !h.readUInt16BE(8)||h.readUInt16BE(8)>=count||h.readUInt32BE(36)>=8)invalid()
}
