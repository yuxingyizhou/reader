// Repack Blender's separate vertex/index streams. No textures or animations in these samples.
import fs from 'node:fs';
import {MeshoptEncoder as encoder} from 'meshoptimizer';
await encoder.ready;
const ext='EXT_meshopt_compression';
for(const name of ['academy','academy-low','library-ship','library-ship-low','bookshop','karst','bookshop-low','karst-low']){
 const file='public/atlas/'+name+'.glb';
 const glb=fs.readFileSync(file),end=20+glb.readUInt32LE(12);
 const doc=JSON.parse(glb.subarray(20,end));
 if(doc.extensionsRequired?.includes(ext))continue;
 const chunks=[];
 let total=0;
 for(const [i,v] of doc.bufferViews.entries()){
  const attrs=doc.accessors.filter(a=>a.bufferView===i);
  if(attrs.length!==1||v.buffer!==0||v.byteStride)throw Error('Expected a separate stream per accessor');
  const {count}=attrs[0],byteStride=v.byteLength/count;
  const mode=v.target===34963?'TRIANGLES':'ATTRIBUTES';
  const start=end+8+(v.byteOffset??0);
  if(attrs[0].componentType===5126){
   for(let j=start;j<start+v.byteLength;j+=4){
    glb.writeFloatLE(Math.round(glb.readFloatLE(j)*4096)/4096,j);
   }
   for(const key of ['min','max'])if(attrs[0][key])attrs[0][key]=attrs[0][key].map(n=>Math.round(n*4096)/4096);
  }
  const bytes=encoder.encodeGltfBuffer(glb.subarray(start,start+v.byteLength),count,byteStride,mode);
  v.buffer=1;
  v.extensions={[ext]:{buffer:0,byteOffset:total,byteLength:bytes.length,byteStride,count,mode}};
  const pad=Buffer.alloc((4-bytes.length%4)%4);
  chunks.push(bytes,pad);total+=bytes.length+pad.length;
 }
 doc.buffers=[{byteLength:total},{...doc.buffers[0],extensions:{[ext]:{fallback:true}}}];
 for(const key of ['extensionsUsed','extensionsRequired'])(doc[key]??=[]).push(ext);
 const json=Buffer.from(JSON.stringify(doc));
 const header=Buffer.alloc(20),pad=Buffer.alloc((4-json.length%4)%4,32),bin=Buffer.alloc(8);
 const size=json.length+pad.length;
 [0x46546c67,2,28+size+total,size,0x4e4f534a].forEach((n,i)=>header.writeUInt32LE(n,4*i));
 bin.writeUInt32LE(total);bin.writeUInt32LE(0x004e4942,4);
 fs.writeFileSync(file,Buffer.concat([header,json,pad,bin,...chunks]));
 console.log(name,fs.statSync(file).size);
}
