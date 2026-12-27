import {lyricLines} from '../../../lib/music/lyrics';
import type {Env} from '../env';
import {authRuntime} from '../auth/auth';
import {assertOrigin,body} from '../security';
import {fail,json} from '../errors';
import {netease,object,musicId,toTrack,toPlaylist,toPlayback} from './upstream';
import {beginChallenge,createChallenge,claimPoll,openMusic,saveConnection,disconnectMusic,readConnection} from './vault';
import {musicConfiguration} from './configuration';
const inputs:Record<string,string[]>={qr:[],'qr/check':['id'],disconnect:[],search:['q','page'],playlists:['page'],tracks:['id','page'],details:['ids'],lyrics:['id'],playback:['id','level']};
function page(value:unknown){if(value===undefined)return 1;if(!Number.isInteger(value)||Number(value)<1||Number(value)>200)fail('INVALID_INPUT');return Number(value);}
function id(value:unknown){const n=musicId(value);if(!n)fail('INVALID_INPUT');return n;}
function successful(value:unknown){const r=object(value);if(r.code&&r.code!==200)fail(r.code===301?'MUSIC_RECONNECT_REQUIRED':'MUSIC_UPSTREAM_UNAVAILABLE',r.code===301?409:502);return r;}
async function limitMusic(env:Env,userId:string,action:string,limit:number,window:number):Promise<Response|null>{
 const rate=await authRuntime(env).consumeMusicRate(userId,action,limit,window);if(rate.allowed)return null;
 const response=json({error:{code:'RATE_LIMITED',message:'RATE_LIMITED',retryable:true,retryAfterSeconds:rate.retryAfterSeconds}},429);response.headers.set('Retry-After',String(rate.retryAfterSeconds));return response;
}
export async function routeMusic(request:Request,env:Env):Promise<Response>{
 const action=new URL(request.url).pathname.slice('/api/music/netease/'.length);
 if(action==='connection'){
  if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);
  const configuration=await musicConfiguration(env);
  const actor=await authRuntime(env).resolveActor(request),requiresLogin=!actor||actor.isAnonymous;
  const row=configuration.enabled&&!requiresLogin?await env.DB.prepare('SELECT updated_at FROM music_connections WHERE user_id=?').bind(actor!.userId).first<{updated_at:number}>():null;return json({...configuration,connected:!!row,binding:row?String(row.updated_at):undefined,requiresLogin});
 }
 if(!(action in inputs))fail('NOT_FOUND',404);if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);
 const actor=await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}));if(!actor)fail('UNAUTHENTICATED',401);if(actor.isAnonymous)fail('MUSIC_ACCOUNT_REQUIRED',403);
 const raw=await body<unknown>(request,4096),input=object(raw);if(!raw||Array.isArray(raw)||typeof raw!=='object'||Object.keys(input).some(k=>!inputs[action].includes(k)))fail('INVALID_INPUT');
 if(action==='disconnect'){await disconnectMusic(env.DB,actor.userId);return json({ok:true});}
 const configuration=await musicConfiguration(env);if(!configuration.enabled)fail(configuration.configurationError||'MUSIC_UNCONFIGURED',503);
 if(action==='qr'){
  const limited=await limitMusic(env,actor.userId,'qr',5,600000);if(limited)return limited;
  const generation=await beginChallenge(env,actor,Date.now());
  const key=object(successful(await netease(env,'qrKey',{})).data).unikey;if(typeof key!=='string'||!key||key.length>512)fail('MUSIC_UPSTREAM_INVALID',502);
  const image=object(successful(await netease(env,'qrCreate',{key})).data).qrimg;
  if(typeof image!=='string'||!/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(image)||image.length>200000)fail('MUSIC_UPSTREAM_INVALID',502);
  return json(await createChallenge(env,actor,key,image,Date.now(),generation));
 }
 if(action==='qr/check'){
  if(typeof input.id!=='string'||!/^[0-9a-f-]{36}$/.test(input.id))fail('INVALID_INPUT');
  const sealed=await claimPoll(env.DB,actor,input.id,Date.now()),key=await openMusic<string>(env.MUSIC_CREDENTIAL_KEY!,actor.userId,'challenge',sealed);
  const r=object(await netease(env,'qrCheck',{key}));
  if(r.code===800)return json({state:'expired'});
  if(r.code===801||r.code===802)return json({state:r.code===802?'confirming':'waiting'});
  if(r.code!==803||typeof r.cookie!=='string'||!r.cookie||r.cookie.length>16384)fail('MUSIC_UPSTREAM_INVALID',502);
  const logged=object(await netease(env,'login',{},r.cookie)),uid=musicId(object(object(logged.data).profile).userId);
  if(!uid)fail('MUSIC_RECONNECT_REQUIRED',409);
  if(!await saveConnection(env,actor,input.id,r.cookie,uid,Date.now()))fail('MUSIC_QR_EXPIRED',410);
  return json({state:'connected'});
 }
 const limited=await limitMusic(env,actor.userId,action,30,60000);if(limited)return limited;
 const connection=await readConnection(env,actor.userId);if(!connection)fail('MUSIC_RECONNECT_REQUIRED',409);
 if(action==='playlists'){
  const n=page(input.page),r=successful(await netease(env,'playlists',{uid:connection.uid,offset:(n-1)*20},connection.cookie));
  const source=Array.isArray(r.playlist)?r.playlist:[];return json({items:source.slice(0,20).map(toPlaylist).filter(Boolean),page:n,hasMore:!!r.more||source.length>20});
 }
 if(action==='lyrics'){
  const song=successful(await netease(env,'lyrics',{id:id(input.id)}));
  const lines=song.nolyric||song.uncollected?[]:lyricLines(object(song.lrc).lyric);
  return json({lines});
 }
 if(action==='playback'){
  const requested=id(input.id),r=successful(await netease(env,'playback',{id:requested,level:input.level===undefined?'standard':input.level},connection.cookie)),rows=Array.isArray(r.data)?r.data:[],song=rows.find(row=>musicId(object(row).id)===requested);
  if(rows.length&&!song)fail('MUSIC_PLAYBACK_MISMATCH',502,true);return json(toPlayback(song));
 }
 if(action==='details'){
  if(!Array.isArray(input.ids)||!input.ids.length||input.ids.length>50)fail('INVALID_INPUT');
  const r=successful(await netease(env,'details',{ids:input.ids.map(id).join(',')},connection.cookie));return json({items:(Array.isArray(r.songs)?r.songs:[]).slice(0,50).map(toTrack).filter(Boolean)});
 }
 const n=page(input.page);let source:unknown[]=[],total=0;
 if(action==='search'){
  if(typeof input.q!=='string'||!input.q.trim()||input.q.length>100)fail('INVALID_INPUT');
  const r=object(successful(await netease(env,'search',{keywords:input.q.trim(),offset:(n-1)*30},connection.cookie)).result);source=Array.isArray(r.songs)?r.songs:[];total=Number(r.songCount)||0;
 }else{const r=successful(await netease(env,'tracks',{id:id(input.id),offset:(n-1)*50},connection.cookie));source=Array.isArray(r.songs)?r.songs:[];total=source.length===50?n*50+1:0;}
 const count=action==='search'?30:50;return json({items:source.slice(0,count).map(toTrack).filter(Boolean),page:n,hasMore:total>n*count});
}
