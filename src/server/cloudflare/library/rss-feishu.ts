import type {Env} from '../env';
import type {Actor} from '../protocol';
import type {FeedArticle} from '../../../lib/library/rss';
import {DomainError,fail,json} from '../errors';
import {body} from '../security';
import {one,read} from '../db';
import {fetchFeed} from './rss';

const DAY=86400000;
const OFFSETS:Record<string,number>={'Asia/Shanghai':8,'Asia/Tokyo':9,'UTC':0};
const MAX_SOURCES=20;
const enc=new TextEncoder();
type Credentials={webhook:string;secret:string};
type Settings={owner_id:string;enabled:number;time:string;timezone:string;credential:string|null;next_run_at:number;revision:number;last_test_at:number};
type Source={id:string;title:string;source_url:string};
type Summary={title:string;articles:FeedArticle[];failed:boolean;undated:number};
export function scheduleNext(now:number,time:string,timezone:string){
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)||!Object.hasOwn(OFFSETS,timezone))fail('INVALID_INPUT');
 const offset=OFFSETS[timezone]*3600000;
 const [hour,minute]=time.split(':').map(Number);
 const today=Math.floor((now+offset)/DAY)*DAY-offset+hour*3600000+minute*60000;
 return today>now?today:today+DAY;
}
export function localDay(now:number,timezone:string){return new Date(now+OFFSETS[timezone]*3600000).toISOString().slice(0,10);}
export function validateWebhook(raw:unknown){
 if(typeof raw!=='string'||!/^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9-]{16,128}$/.test(raw))fail('FEISHU_INVALID_WEBHOOK');
 return raw;
}
const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v));
const unb64=(v:string)=>Uint8Array.from(atob(v),c=>c.charCodeAt(0));
async function key(env:Env){
 if(env.AUTH_SECRET.length<32)fail('FEISHU_ENCRYPTION_UNAVAILABLE',503);
 const root=await crypto.subtle.importKey('raw',enc.encode(env.AUTH_SECRET),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(env.APP_ORIGIN),info:enc.encode('reader-rss-feishu-v1')},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(env:Env,owner:string,c:Credentials){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('rss-feishu:'+owner)},await key(env),enc.encode(JSON.stringify(c)));
 return JSON.stringify({iv:b64(iv),cipher:b64(new Uint8Array(encrypted))});
}
async function unseal(env:Env,owner:string,value:string):Promise<Credentials>{
 try{
  const {iv,cipher}=JSON.parse(value);
  const c=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:enc.encode('rss-feishu:'+owner)},await key(env),unb64(cipher))));
  return {webhook:validateWebhook(c.webhook),secret:typeof c.secret==='string'?c.secret:''};
 }catch{fail('FEISHU_ENCRYPTION_UNAVAILABLE',503);}
}
export async function feishuSign(timestamp:string,secret:string){
 const k=await crypto.subtle.importKey('raw',enc.encode(timestamp+'\n'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return b64(new Uint8Array(await crypto.subtle.sign('HMAC',k,new Uint8Array(0))));
}
class FeishuRejection extends DomainError{
 constructor(public providerCode:number|null,public providerStatus:number){
  super('FEISHU_REJECTED',502);
 }
}
async function send(c:Credentials,payload:Record<string,unknown>,fetcher:typeof fetch=fetch){
 const timestamp=String(Math.floor(Date.now()/1000));
 const data={...payload,...(c.secret?{timestamp,sign:await feishuSign(timestamp,c.secret)}:{})};
 let response:Response;
 try{response=await fetcher(validateWebhook(c.webhook),{method:'POST',redirect:'manual',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});}
 catch{fail('FEISHU_DELIVERY_UNKNOWN',502);}
 const result=await response.json().catch(()=>null) as {code?:unknown;StatusCode?:unknown}|null;
 const value=result?.code??result?.StatusCode;
 const code=typeof value==='number'&&Number.isSafeInteger(value)?value:null;
 if(!response.ok||code!==null&&code!==0)throw new FeishuRejection(code,response.status);
 if(code===null)fail('FEISHU_DELIVERY_UNKNOWN',502);
}
async function config(env:Env,owner:string){return one<Settings>(env.DB,'SELECT * FROM library_rss_feishu WHERE owner_id=?',[owner]);}
async function view(env:Env,owner:string){
 const row=await config(env,owner);
 const lastRun=await one(env.DB,'SELECT local_day AS day,status,source_count AS sources,failed_count AS failed,article_count AS articles,finished_at AS finishedAt FROM library_rss_feishu_runs WHERE owner_id=? ORDER BY scheduled_at DESC LIMIT 1',[owner]);
 return {enabled:!!row?.enabled,time:row?.time??'08:00',timezone:row?.timezone??'Asia/Shanghai',configured:!!row?.credential,nextRunAt:row?.enabled?row.next_run_at:null,revision:row?.revision??0,lastRun};
}
async function writeAs(env:Env,actor:Actor,query:D1PreparedStatement){
 const result=await env.DB.batch([
  env.DB.prepare('INSERT INTO library_write_auth(owner_id,session_id,checked_at) VALUES(?,?,?)').bind(actor.userId,actor.sessionId,Date.now()),
  query,
  env.DB.prepare('DELETE FROM library_write_auth WHERE owner_id=? AND session_id=?').bind(actor.userId,actor.sessionId)
 ]);
 return result[1].meta.changes??0;
}
export async function routeFeishu(request:Request,env:Env,actor:Actor){
 try{return await handleFeishu(request,env,actor);}
 catch(error){
  if(error instanceof FeishuRejection)return json({error:{code:error.code,message:error.code,retryable:false,providerCode:error.providerCode,providerStatus:error.providerStatus}},error.status);
  if(error instanceof Error&&/no such table: (?:main\.)?library_rss_feishu(?:_runs)?\b/i.test(error.message))fail('FEISHU_MIGRATIONS_REQUIRED',503);
  throw error;
 }
}
async function handleFeishu(request:Request,env:Env,actor:Actor){
 const method=request.method, path=new URL(request.url).pathname;
 if(path.endsWith('/test')){
  if(method!=='POST')fail('METHOD_NOT_ALLOWED',405);
  const row=await config(env,actor.userId);if(!row?.credential)fail('FEISHU_NOT_CONFIGURED');
  const now=Date.now();
  const updated=await writeAs(env,actor,env.DB.prepare('UPDATE library_rss_feishu SET last_test_at=? WHERE owner_id=? AND revision=? AND last_test_at<=?').bind(now,actor.userId,row.revision,now-60000));
  if(!updated)fail('RATE_LIMITED',429);
  await send(await unseal(env,actor.userId,row.credential),{msg_type:'text',content:{text:'Reader｜飞书连接测试成功。每日 RSS 简报将按设置发送。'}});
  return json({ok:true});
 }
 if(method==='GET')return json(await view(env,actor.userId));
 if(method!=='PATCH')fail('METHOD_NOT_ALLOWED',405);
 const input=await body<Record<string,unknown>>(request,4096);
 if(!input||typeof input!=='object'||typeof input.enabled!=='boolean'||typeof input.time!=='string'||typeof input.timezone!=='string'||!Number.isSafeInteger(input.revision))fail('INVALID_INPUT');
 const now=Date.now(),next=scheduleNext(now,input.time,input.timezone);
 const row=await config(env,actor.userId);
 if((row?.revision??0)!==input.revision)fail('REVISION_CONFLICT',409);
 let credential=row?.credential??null;
 if(input.disconnect===true){if(input.enabled)fail('INVALID_INPUT');credential=null;}
 else if(input.webhook!==undefined&&input.webhook!==''){
  if(input.secret!==undefined&&(typeof input.secret!=='string'||input.secret.length>512))fail('INVALID_INPUT');
  credential=await seal(env,actor.userId,{webhook:validateWebhook(input.webhook),secret:typeof input.secret==='string'?input.secret.trim():''});
 }
 if(input.enabled&&!credential)fail('FEISHU_NOT_CONFIGURED');
 const query=row?env.DB.prepare('UPDATE library_rss_feishu SET enabled=?,time=?,timezone=?,credential=?,next_run_at=?,revision=revision+1 WHERE owner_id=? AND revision=?').bind(Number(input.enabled),input.time,input.timezone,credential,next,actor.userId,row.revision):
  env.DB.prepare('INSERT OR IGNORE INTO library_rss_feishu(owner_id,enabled,time,timezone,credential,next_run_at) VALUES(?,?,?,?,?,?)').bind(actor.userId,Number(input.enabled),input.time,input.timezone,credential,next);
 if(!await writeAs(env,actor,query))fail('REVISION_CONFLICT',409);
 return json(await view(env,actor.userId));
}
export function articlesInWindow(items:FeedArticle[],end:number,start=end-DAY){
 return items.filter(a=>{const date=a.publishedAt?Date.parse(a.publishedAt):NaN;return date>start&&date<=end;});
}
type PostElement={tag:'text';text:string}|{tag:'a';text:string;href:string};
export function digestPayload(day:string,summaries:Summary[],skipped:number,origin:string){
 const total=summaries.reduce((n,s)=>n+s.articles.length,0),failed=summaries.filter(s=>s.failed).length;
 const content:PostElement[][]=[[{tag:'text',text:'订阅源 '+summaries.length+'｜成功 '+(summaries.length-failed)+'｜失败 '+failed+'｜新增 '+total+' 篇'}]];
 if(skipped)content.push([{tag:'text',text:'另有 '+skipped+' 个订阅源超过本版单次上限，未检查。'}]);
 const undated=summaries.reduce((n,s)=>n+s.undated,0);
 if(undated)content.push([{tag:'text',text:'另有 '+undated+' 篇无有效发布日期，不计入每日新增。'}]);
 for(const source of summaries)content.push([{tag:'text',text:source.title.slice(0,60)+'：'+(source.failed?'更新失败':source.articles.length+' 篇新增')}]);
 const recent=summaries.flatMap(s=>s.articles.map(article=>({source:s.title,article}))).sort((a,b)=>(b.article.publishedAt??'').localeCompare(a.article.publishedAt??''));
 let shown=0;
 for(const {source,article} of recent.slice(0,20)){
  const line:PostElement[]=[{tag:'text',text:source.slice(0,40)+' · '},{tag:'a',text:article.title.slice(0,120),href:article.url}];
  if(enc.encode(JSON.stringify([...content,line])).length>15000)break;
  content.push(line);shown++;
 }
 if(total>shown)content.push([{tag:'text',text:'另有 '+(total-shown)+' 篇未在简报展开。'}]);
 content.push([{tag:'a',text:'打开 Reader',href:origin}]);
 return {msg_type:'post',content:{post:{zh_cn:{title:'Reader｜每日 RSS 简报 · '+day,content}}}};
}
async function finish(env:Env,owner:string,day:string,status:string,sources=0,failed=0,articles=0){
 await env.DB.prepare("UPDATE library_rss_feishu_runs SET status=?,source_count=?,failed_count=?,article_count=?,finished_at=? WHERE owner_id=? AND local_day=? AND status='running'").bind(status,sources,failed,articles,Date.now(),owner,day).run();
}
async function runOne(env:Env,row:Settings,now:number){
 // If the platform was unavailable for multiple days, send only the most recent scheduled 24-hour window.
 const due=row.next_run_at+Math.floor((now-row.next_run_at)/DAY)*DAY,day=localDay(due,row.timezone);
 const results=await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO library_rss_feishu_runs(owner_id,local_day,scheduled_at,status) SELECT owner_id,?,?,'running' FROM library_rss_feishu WHERE owner_id=? AND enabled=1 AND revision=? AND next_run_at=?").bind(day,due,row.owner_id,row.revision,row.next_run_at),
  env.DB.prepare('UPDATE library_rss_feishu SET next_run_at=? WHERE owner_id=? AND enabled=1 AND revision=? AND next_run_at=?').bind(scheduleNext(now,row.time,row.timezone),row.owner_id,row.revision,row.next_run_at)
 ]);
 if(!results[0].meta.changes)return;
 let sources=0,failed=0,articles=0;
 try{
  const credential=await unseal(env,row.owner_id,row.credential!);
  const params=[row.owner_id];
  const where="owner_id=? AND kind='newsletter' AND status='following' AND source_url IS NOT NULL";
  const count=(await one<{n:number}>(env.DB,'SELECT COUNT(*) n FROM library_content_items WHERE '+where,params))?.n??0;
  const selected=await read<Source>(env.DB,{sql:'SELECT id,title,source_url FROM library_content_items WHERE '+where+' ORDER BY saved_at,id LIMIT '+MAX_SOURCES,params});
  const summaries:Summary[]=[];
  for(let i=0;i<selected.length;i+=3){
   const group=await Promise.all(selected.slice(i,i+3).map(async source=>{
    try{const feed=await fetchFeed(source.source_url);return {title:source.title,articles:articlesInWindow(feed.items,due),failed:false,undated:feed.items.filter(a=>!a.publishedAt).length};}
    catch{return {title:source.title,articles:[],failed:true,undated:0};}
   }));summaries.push(...group);
  }
  sources=summaries.length;failed=summaries.filter(s=>s.failed).length;articles=summaries.reduce((n,s)=>n+s.articles.length,0);
  const current=await one<Settings>(env.DB,'SELECT f.* FROM library_rss_feishu f JOIN user u ON u.id=f.owner_id WHERE f.owner_id=? AND COALESCE(u.banned,0)=0',[row.owner_id]);
  if(!current?.enabled||current.revision!==row.revision){await finish(env,row.owner_id,day,'cancelled',sources,failed,articles);return;}
  await send(credential,digestPayload(day,summaries,Math.max(0,count-selected.length),env.APP_ORIGIN));
  await finish(env,row.owner_id,day,'sent',sources,failed,articles);
 }catch(error){
  await finish(env,row.owner_id,day,error instanceof Error&&error.message==='FEISHU_DELIVERY_UNKNOWN'?'unknown':'failed',sources,failed,articles);
 }
}
export async function runFeishuDaily(env:Env,now=Date.now()){
 // A killed invocation may have sent a message before recording success; never blindly resend.
 await env.DB.prepare("UPDATE library_rss_feishu_runs SET status='unknown',finished_at=? WHERE status='running' AND scheduled_at<?").bind(now,now-2*3600000).run();
 const rows=await read<Settings>(env.DB,{sql:"SELECT f.* FROM library_rss_feishu f JOIN user u ON u.id=f.owner_id WHERE f.enabled=1 AND f.credential IS NOT NULL AND f.next_run_at<=? AND COALESCE(u.banned,0)=0 ORDER BY f.next_run_at LIMIT 1",params:[now]});
 if(rows[0])await runOne(env,rows[0],now);
}
