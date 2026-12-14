import type {PDFPageProxy} from 'pdfjs-dist';

type Scan={width:number;height:number;data:Uint8Array|Uint8ClampedArray};

// A hint only. Verify the actual display list and decoded pixels before drawing.
export function scanHint(initial:Uint8Array){
 const header=new TextDecoder('latin1').decode(initial.subarray(0,65536));
 for(const [dict] of header.matchAll(/<<[^<>]{1,2048}>>/g)){
  if(!/\/DCTDecode\b/.test(dict)||!/\/DeviceRGB\b/.test(dict))continue;
  const height=Number(/\/Height\s+(\d+)/.exec(dict)?.[1]);
  const width=Number(/\/Width\s+(\d+)/.exec(dict)?.[1]);
  if(width>0&&width<=4096&&height>=10000&&height>10*width&&height*width<=32000000)return true;
 }
 return false;
}

export async function readScan(page:PDFPageProxy):Promise<Scan|null>{
 const [x,y,w,h]=page.view;
 if(x!==0||y!==0||page.rotate!==0||h<10*w)return null;
 const {OPS,ImageKind}=await import('pdfjs-dist');
 const {fnArray,argsArray}=await page.getOperatorList();
 const expected=[OPS.save,OPS.transform,OPS.dependency,OPS.paintImageXObject,OPS.restore];
 if(fnArray.length!==expected.length||expected.some((op,i)=>op!==fnArray[i]))return null;
 const [a,b,c,d,e,f]=argsArray[1];
 if(b||c||e||f||Math.abs(a-w)>.05||Math.abs(d-h)>.05)return null;
 const [id,width,height]=argsArray[3];
 if(width>4096||height<10000||width*height>32000000)return null;
 const image=await new Promise<Scan&{kind:number}>((resolve,reject)=>page.objs.get(id,resolve,reject));
 if(image?.kind!==ImageKind.RGB_24BPP||image.width!==width||image.height!==height||
    image.data?.length!==width*height*3)return null;
 return image;
}

// Work in source rows with a small overlap for interpolation at strip boundaries.
export function drawScan(canvas:HTMLCanvasElement,scan:Scan,top:number,pageHeight:number){
 const scale=pageHeight/scan.height;
 const start=Math.max(0,Math.floor(top/scale)-2);
 const end=Math.min(scan.height,Math.ceil((top+canvas.height)/scale)+2);
 if(end<=start||end-start>4096||scan.width*(end-start)>4000000)return false;
 const tile=document.createElement('canvas');
 tile.width=scan.width;
 tile.height=end-start;
 const src=tile.getContext('2d'),dst=canvas.getContext('2d');
 if(!src||!dst)return false;
 const pixels=src.createImageData(tile.width,tile.height);
 const rgba=pixels.data,rgb=scan.data;
 for(let i=0,j=start*scan.width*3;i<rgba.length;i+=4){
  rgba[i]=rgb[j++];rgba[i+1]=rgb[j++];rgba[i+2]=rgb[j++];rgba[i+3]=255;
 }
 src.putImageData(pixels,0,0);
 dst.imageSmoothingEnabled=true;
 dst.imageSmoothingQuality='high';
 dst.drawImage(tile,0,start*scale-top,canvas.width,tile.height*scale);
 tile.width=0;
 return true;
}
