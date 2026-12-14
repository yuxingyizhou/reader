import {expect,it,vi} from 'vitest';
import {drawScan,scanHint} from '../src/components/series/scan';

it('limits native-size decoding to bounded tall RGB JPEG scans',()=>{
 const header=(width:number,height:number)=>new TextEncoder().encode(
  '<</ColorSpace/DeviceRGB/Filter/DCTDecode/Height '+height+'/Width '+width+'>>stream');
 expect(scanHint(header(551,47672))).toBe(true);
 expect(scanHint(header(551,43860))).toBe(true);
 expect(scanHint(header(551,900))).toBe(false);
 expect(scanHint(header(1024,47672))).toBe(false);
});

it('reads the correct source rows across a strip boundary without allocating a full page',()=>{
 const drawImage=vi.fn(),putImageData=vi.fn();
 const context={drawImage,putImageData,createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)})};
 const canvas={width:2,height:640,getContext:()=>context} as unknown as HTMLCanvasElement;
 vi.stubGlobal('document',{createElement:()=>({getContext:()=>context})});
 try{
  const data=new Uint8Array(3*47672);
  data.set([10,20,30],320*3);
  expect(drawScan(canvas,{data,width:1,height:47672},640,95344)).toBe(true);
  expect(drawImage.mock.calls[0].slice(1)).toEqual([0,-4,2,648]);
  expect([...putImageData.mock.calls[0][0].data.slice(8,12)]).toEqual([10,20,30,255]);
 }finally{vi.unstubAllGlobals();}
});
