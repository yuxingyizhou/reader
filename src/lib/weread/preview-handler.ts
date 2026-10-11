import {loadWereadPreview,readLimitedJson} from './client';
import type {Actor} from '../../server/cloudflare/protocol';
type Dependencies={enabled:boolean;origin:string;resolveActor:(request:Request)=>Promise<Actor|null>;allowPreview:(actor:Actor)=>Promise<void>;load:typeof loadWereadPreview};
const messages:Record<string,string>={DISABLED:'微信导入暂未开启，可使用文件或手动添加。',UNAUTHORIZED:'请重新登录后导入。',FORMAL_ACCOUNT_REQUIRED:'微信导入需要登录正式账户。',INVALID_INPUT:'请填写有效的个人 API Key。',RESPONSE_TOO_LARGE:'数据超过安全上限，请使用文件分批导入。',BODY_TOO_LARGE:'请求过大，请重新填写。',RATE_LIMITED:'预览太频繁，请一分钟后再试。',UPSTREAM_RATE_LIMITED:'微信接口暂时限流，请稍后再试。',KEY_REJECTED:'个人 Key 已失效或没有访问权限，请在微信读书检查。',UPGRADE_REQUIRED:'微信接口版本已更新，需要管理员更新接入后再试。',UPSTREAM_TIMEOUT:'微信书架请求超时，请稍后重试。',UPSTREAM_INVALID:'暂时无法取得微信书架，请稍后重试。'};
const response=(code:string,status:number)=>Response.json({error:{code,message:messages[code]||messages.UPSTREAM_INVALID}},{status,headers:{'Cache-Control':'no-store'}});
export async function handleWereadPreview(request:Request,d:Dependencies):Promise<Response>{
 if(request.headers.get('origin')!==d.origin)return response('ORIGIN_REJECTED',403);
 if(!d.enabled)return response('DISABLED',503);
 try{
  const user=await d.resolveActor(new Request(request.url,{headers:request.headers}));if(!user)return response('UNAUTHORIZED',401);if(user.isAnonymous)return response('FORMAL_ACCOUNT_REQUIRED',403);
  if(Number(request.headers.get('content-length'))>4096)return response('BODY_TOO_LARGE',413);
  let data;try{data=await readLimitedJson(new Response(request.body),4096);}catch(e){return response(String(e).includes('RESPONSE_TOO_LARGE')?'BODY_TOO_LARGE':'INVALID_INPUT',String(e).includes('RESPONSE_TOO_LARGE')?413:400);}
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(k=>k!=='apiKey')||typeof data.apiKey!=='string')return response('INVALID_INPUT',400);
  const key=data.apiKey.trim();if(!/^wrk-\S+$/.test(key)||key.length>1024)return response('INVALID_INPUT',400);
  await d.allowPreview(user);
  const preview=await d.load(key,{fetcher:fetch,signal:request.signal});return Response.json({preview},{headers:{'Cache-Control':'no-store'}});
 }catch(e){const s=String(e);const code=Object.keys(messages).find(c=>s.includes(c))||'UPSTREAM_INVALID';return response(code,code==='RATE_LIMITED'||code==='UPSTREAM_RATE_LIMITED'?429:code==='UPSTREAM_TIMEOUT'?504:code==='RESPONSE_TOO_LARGE'?413:502);}
}
