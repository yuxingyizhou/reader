import {isLevel} from '../../../lib/music/quality';
import type {Env} from '../env';
import {DomainError,fail} from '../errors';
import type {MusicTrack,MusicPlaylist,Playback} from '../../../lib/music/types';
const actions={
 lyrics:{path:'/lyric',keys:['id']},
 qrKey:{path:'/login/qr/key',keys:[]},qrCreate:{path:'/login/qr/create',keys:['key']},qrCheck:{path:'/login/qr/check',keys:['key']},
 login:{path:'/login/status',keys:[]},playlists:{path:'/user/playlist',keys:['uid','offset']},tracks:{path:'/playlist/track/all',keys:['id','offset']},
 search:{path:'/cloudsearch',keys:['keywords','offset']},details:{path:'/song/detail',keys:['ids']},playback:{path:'/song/url/v1',keys:['id','level']}
} as const;
export type NeteaseAction=keyof typeof actions;
export function musicApiBase(value:string|undefined):URL{
 let base:URL;try{base=new URL(value||'');}catch{fail('MUSIC_API_BASE_INVALID',503);}
 if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash)fail('MUSIC_API_BASE_INVALID',503);
 return base;
}
export function object(value:unknown):Record<string,any>{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:{};}
export function musicId(value:unknown):string|null{const s=String(value??'');return /^[1-9][0-9]{0,17}$/.test(s)?s:null;}
function text(value:unknown,max=300){return typeof value==='string'?value.slice(0,max):'';}
export function mediaUrl(value:unknown):string|null{
 try{const url=new URL(String(value));if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)return null;
  if(!/^(?:p\d+|m\d+)\.music\.126\.net$/.test(url.hostname)&&url.hostname!=='music.163.com')return null;
  url.protocol='https:';return url.href.length<=4096?url.href:null;
 }catch{return null;}
}
export function toTrack(value:unknown):MusicTrack|null{const r=object(value),id=musicId(r.id);if(!id)return null;const a=object(r.al||r.album);return {id,title:text(r.name),artists:(Array.isArray(r.ar||r.artists)?r.ar||r.artists:[]).slice(0,12).map((x:unknown)=>text(object(x).name,100)).filter(Boolean),album:text(a.name),coverUrl:mediaUrl(a.picUrl),durationMs:Math.max(0,Math.min(86400000,Number(r.dt||r.duration)||0))};}
export function toPlaylist(value:unknown):MusicPlaylist|null{const r=object(value),id=musicId(r.id);return id?{id,title:text(r.name),coverUrl:mediaUrl(r.coverImgUrl),trackCount:Math.max(0,Math.min(100000,Number(r.trackCount)||0))}:null;}
export function toPlayback(value:unknown):Playback{const r=object(value),url=mediaUrl(r.url);if(!url)fail('MUSIC_UNPLAYABLE',422);return {url,level:isLevel(r.level)?r.level:undefined,trial:!!r.freeTrialInfo,expiresAt:Number(r.expi)>0?new Date(Date.now()+Math.min(86400,Number(r.expi))*1000).toISOString():null};}
export async function netease(env:Env,action:NeteaseAction,params:Record<string,string|number>,cookie?:string):Promise<unknown>{
 const config=actions[action];if(!config||Object.keys(params).some(k=>!(config.keys as readonly string[]).includes(k)))fail('MUSIC_INVALID_ACTION');
 const base=musicApiBase(env.NETEASE_API_BASE);
 // Upstream caches POST responses by URL, ignoring the body (including Cookie and IDs).
 // Keep credentials in the body, and isolate even simultaneous requests with a public nonce.
 const url=new URL(base.href.replace(/\/$/,'')+config.path),form=new URLSearchParams();for(const [k,v]of Object.entries(params))form.set(k,String(v));
 const timestamp=String(Date.now());url.searchParams.set('timestamp',timestamp);url.searchParams.set('_reader_request',crypto.randomUUID());form.set('timestamp',timestamp);
 if(cookie)form.set('cookie',cookie);
 if(action==='qrCreate')form.set('qrimg','true');
 if(action==='search'){form.set('limit','30');form.set('type','1');}
 if(action==='playlists'||action==='tracks')form.set('limit',action==='tracks'?'50':'20');
 if(action==='playback'){const level=params.level===undefined?'standard':params.level;if(!isLevel(level))fail('INVALID_INPUT');form.set('level',level);}
 const headers:Record<string,string>={};if(env.NETEASE_ACCESS_CLIENT_ID&&env.NETEASE_ACCESS_CLIENT_SECRET){headers['CF-Access-Client-Id']=env.NETEASE_ACCESS_CLIENT_ID;headers['CF-Access-Client-Secret']=env.NETEASE_ACCESS_CLIENT_SECRET;}
 try{
  const response=await fetch(url.href,{method:'POST',body:form,headers,redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(!response.ok){await response.body?.cancel();fail(response.status===404?'MUSIC_UPSTREAM_NOT_FOUND':'MUSIC_UPSTREAM_UNAVAILABLE',502,true);}
  const reader=response.body?.getReader();if(!reader)fail('MUSIC_UPSTREAM_INVALID',502);
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024){await reader.cancel();fail('MUSIC_UPSTREAM_TOO_LARGE',502);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return JSON.parse(new TextDecoder().decode(bytes));
 }catch(error){if(error instanceof DomainError)throw error;fail('MUSIC_UPSTREAM_UNAVAILABLE',502,true);}
}
