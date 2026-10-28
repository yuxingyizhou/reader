import {readLimitedJson,SKILL_VERSION} from './client';
export type LocalAnnualReadingReport={year:number;timeSeconds:number;readDays:number;months:number[];daily:{date:string;seconds:number}[];asOf:string};
export function shanghaiYear(now=Date.now()):number{return new Date(now+28800000).getUTCFullYear();}
export type WereadAnnualReport={year:number;source:'weread';fetchedAt:string;totalReadSeconds:number;readDays:number|null;months:(number|null)[];daily:{date:string;seconds:number}[];topBooks:{id:string;title:string;author:string;seconds:number}[];summary:{label:string;value:string}[];categories:{name:string;seconds:number}[];hourly:{hour:number;seconds:number|null}[]};
const seconds=(x:unknown):number|null=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=10_000_000_000?x:null;
const text=(x:unknown,max=300)=>typeof x==='string'?x.trim().slice(0,max):'';
const list=(x:unknown):any[]=>Array.isArray(x)?x.slice(0,50):[];
const parts=(key:string)=>{if(!/^\d{9,11}$/.test(key))return null;const d=new Date(Number(key)*1000);if(!Number.isFinite(d.getTime()))return null;const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);return Object.fromEntries(p.map(x=>[x.type,x.value]));};
export function normalizeWereadAnnual(data:any,year:number,now=Date.now()):WereadAnnualReport{
 const total=seconds(data?.totalReadTime);if(total===null)throw Error('UPSTREAM_INVALID');
 const months:(number|null)[]=Array(12).fill(null),daily:WereadAnnualReport['daily']=[];
 for(const [k,v]of Object.entries(data?.readTimes&&typeof data.readTimes==='object'?data.readTimes:{}).slice(0,400)){const p=parts(k),s=seconds(v);if(p&&Number(p.year)===year&&s!==null)months[Number(p.month)-1]=s;}
 for(const [k,v]of Object.entries(data?.dailyReadTimes&&typeof data.dailyReadTimes==='object'?data.dailyReadTimes:{}).slice(0,400)){const p=parts(k),s=seconds(v);if(p&&Number(p.year)===year&&s!==null)daily.push({date:`${p.year}-${p.month}-${p.day}`,seconds:s});}
 return {year,source:'weread',fetchedAt:new Date(now).toISOString(),totalReadSeconds:total,readDays:typeof data.readDays==='number'&&Number.isInteger(data.readDays)&&data.readDays>=0&&data.readDays<=366?data.readDays:null,months,daily:daily.sort((a,b)=>a.date.localeCompare(b.date)),
 topBooks:list(data.readLongest).slice(0,10).flatMap(x=>{const b=x?.book,s=seconds(x?.readTime);return b&&text(b.title)&&s!==null?[{id:text(b.bookId),title:text(b.title),author:text(b.author),seconds:s}]:[];}),
 summary:list(data.readStat).filter(x=>x&&['读过','读完','阅读','笔记'].includes(x.stat)).map(x=>({label:text(x.stat),value:text(x.counts,80)})),
 categories:list(data.preferCategory).flatMap(x=>{const s=seconds(x?.readingTime);return text(x?.categoryTitle)&&s!==null?[{name:text(x.categoryTitle),seconds:s}]:[];}),
 hourly:Array.from({length:24},(_,i)=>({hour:(i+6)%24,seconds:Array.isArray(data.preferTime)&&data.preferTime.length===24?seconds(data.preferTime[i]):null})).sort((a,b)=>a.hour-b.hour)};
}
export async function loadWereadAnnual(apiKey:string,year:number,{fetcher,signal}:{fetcher:typeof fetch;signal:AbortSignal}):Promise<WereadAnnualReport>{
 if(!/^wrk-\S+$/.test(apiKey)||apiKey.length>1024||!Number.isInteger(year)||year<2000||year>shanghaiYear())throw Error('INVALID_INPUT');
 const timeout=AbortSignal.any([signal,AbortSignal.timeout(20000)]);
 try{const r=await fetcher('https://i.weread.qq.com/api/agent/gateway',{method:'POST',redirect:'manual',cache:'no-store',signal:timeout,headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({api_name:'/readdata/detail',skill_version:SKILL_VERSION,mode:'annually',baseTime:Math.floor(Date.UTC(year,6,1)/1000)})});
  if(r.status===401||r.status===403)throw Error('KEY_REJECTED');if(r.status===429)throw Error('UPSTREAM_RATE_LIMITED');if(!r.ok)throw Error('UPSTREAM_INVALID');
  const d=await readLimitedJson(r,1_000_000);if(d&&typeof d==='object'&&'upgrade_info'in d)throw Error('UPGRADE_REQUIRED');if(d?.errcode!=null&&d.errcode!==0)throw Error('UPSTREAM_INVALID');return normalizeWereadAnnual(d,year);
 }catch(e){if(timeout.aborted)throw Error('UPSTREAM_TIMEOUT');if(e instanceof Error&&['KEY_REJECTED','UPSTREAM_RATE_LIMITED','UPGRADE_REQUIRED','UPSTREAM_INVALID','RESPONSE_TOO_LARGE'].includes(e.message))throw e;throw Error('UPSTREAM_INVALID');}
}
