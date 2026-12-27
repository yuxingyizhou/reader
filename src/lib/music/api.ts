import {lower,type Level} from './quality';
import type {LyricLine} from './lyrics';
import type {MusicConnection,MusicPlaylist,MusicTrack,Playback,QrChallenge,QrState,TrackPage} from './types';
export class MusicApiError extends Error{
 readonly retryAfterSeconds:number;
 constructor(code:string,retryAfter:unknown){super(code);const seconds=Number(retryAfter);this.retryAfterSeconds=code==='RATE_LIMITED'&&Number.isFinite(seconds)&&seconds>0?Math.min(600,Math.ceil(seconds)):0;}
}
export function musicError(error:unknown){const code=error instanceof Error?error.message:'';return ({MUSIC_UNCONFIGURED:'音乐服务暂未启用，请联系管理员。',MUSIC_CREDENTIAL_KEY_MISSING:'当前 Worker 缺少 MUSIC_CREDENTIAL_KEY，请管理员添加音乐加密 Secret 并部署。',MUSIC_CREDENTIAL_KEY_INVALID:'MUSIC_CREDENTIAL_KEY 格式无效，需要 32 字节的 Base64 密钥；Secret 只填写生成结果，请管理员更正并部署。',MUSIC_API_BASE_MISSING:'音乐服务地址尚未配置，请联系管理员。',MUSIC_API_BASE_INVALID:'NETEASE_API_BASE 格式无效，需要 HTTPS 地址，且不能包含账号、密码、查询参数或锚点。',MUSIC_UPSTREAM_NOT_FOUND:'网易云 API 路径不可用，请管理员检查上游地址。',MUSIC_UPSTREAM_UNAVAILABLE:'网易云服务暂时无法连接，请稍后重试。',MUSIC_ACCOUNT_REQUIRED:'请先登录朝生暮死邮箱账号。',UNAUTHENTICATED:'请先登录朝生暮死账号。',MUSIC_RECONNECT_REQUIRED:'连接已失效，请重新扫码。',MUSIC_QR_EXPIRED:'二维码已失效，请重新生成。',MUSIC_SEEK_UNAVAILABLE:'暂时无法跳转，请等待音源加载后重试。',MUSIC_PLAYBACK_MISMATCH:'音乐服务返回的音源与所选歌曲不一致，请重试。',MUSIC_UNPLAYABLE:'这首歌暂时无法播放，可能受到版权或会员限制。',RATE_LIMITED:'操作太频繁，请稍后重试。',PLAY_DENIED:'浏览器暂停了播放，请再次点击播放。'} as Record<string,string>)[code]||'音乐暂时不可用，请稍后重试。';}
async function call<T>(path:string,input?:unknown,signal?:AbortSignal):Promise<T>{const r=await fetch('/api/music/netease/'+path,{method:input===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:input===undefined?{}:{'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});const data=await r.json() as T&{error?:{code:string;retryAfterSeconds?:number}};if(!r.ok)throw new MusicApiError(data.error?.code||'MUSIC_UPSTREAM_UNAVAILABLE',data.error?.retryAfterSeconds??r.headers.get('retry-after'));return data;}
export const musicApi={lyrics:(id:string,s:AbortSignal)=>call<{lines:LyricLine[]}>('lyrics',{id},s),connection:(s?:AbortSignal)=>call<MusicConnection>('connection',undefined,s),createQr:(s?:AbortSignal)=>call<QrChallenge>('qr',{},s),checkQr:(id:string,s?:AbortSignal)=>call<QrState>('qr/check',{id},s),disconnect:(s?:AbortSignal)=>call<{ok:true}>('disconnect',{},s),search:(q:string,page=1,s?:AbortSignal)=>call<TrackPage>('search',{q,page},s),playlists:(page=1,s?:AbortSignal)=>call<{items:MusicPlaylist[];page:number;hasMore:boolean}>('playlists',{page},s),tracks:(id:string,page=1,s?:AbortSignal)=>call<TrackPage>('tracks',{id,page},s),details:(ids:string[],s?:AbortSignal)=>call<{items:MusicTrack[]}>('details',{ids},s),async playback(id:string,s?:AbortSignal,level:Level='hires'):Promise<Playback>{
 // Retry only unavailable qualities. Authentication errors and rate limits must stop here.
 for(let next:Level|undefined=level;next;next=lower(next)){
  s?.throwIfAborted();
  try{return {...await call<Playback>('playback',{id,level:next},s),requested:next}}
  catch(e){if(!(e instanceof MusicApiError)||e.message!=='MUSIC_UNPLAYABLE')throw e}
 }
 throw Error('MUSIC_UNPLAYABLE')
}};
