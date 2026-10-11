export const LEASE_MS=45000,MAX_CONFIRM_MS=20000,REST_MS=300000,IDLE_MS=7200000,PROMPT_MS=900000;
export function iso(ms:number){return new Date(ms).toISOString();}
export function confirmedWindow(lastTick:number,lease:number,now:number,state:string){
 if(state!=='reading'||now>=lease||now<=lastTick)return null;
 const start=Math.max(lastTick,now-MAX_CONFIRM_MS);return {start,end:now,seconds:(now-start)/1000};
}
export function splitShanghai(start:number,end:number):{day:string;seconds:number}[]{
 const pieces:{day:string;seconds:number}[]=[];
 while(start<end){const shifted=start+8*3600000,next=(Math.floor(shifted/86400000)+1)*86400000-8*3600000,stop=Math.min(end,next);
  pieces.push({day:new Date(shifted).toISOString().slice(0,10),seconds:(stop-start)/1000});start=stop;
 }return pieces;
}
