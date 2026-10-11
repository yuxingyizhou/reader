export {ReadingCoordinator} from '../../src/server/cloudflare/coordinator';
export {AuthRuntime} from '../../src/server/cloudflare/auth-runtime';
import type {Env} from '../../src/server/cloudflare/env';
import {authRuntime,coordinator} from '../../src/server/cloudflare/auth';
import {body} from '../../src/server/cloudflare/security';
import {json,errorResponse} from '../../src/server/cloudflare/errors';
import type {ApiRequest} from '../../src/server/cloudflare/protocol';
import {route} from '../../src/server/cloudflare/router';
export default {async fetch(request:Request,env:Env){
 const path=new URL(request.url).pathname;
 try{
  // Only this test worker exposes reservation controls; the production dispatcher does not.
  if(path==='/__test/reserve')return json(await coordinator(env).reserveAccountChange(new Request(request.url,{headers:request.headers})));
  if(path==='/__test/verify'){const a=await body<{userId:string;nonce:string}>(request);return json(await coordinator(env).verifyAccountChange(a.userId,a.nonce));}
  if(path==='/__test/finish'){const a=await body<{userId:string;nonce:string}>(request);await coordinator(env).finishAccountChange(a.userId,a.nonce);return json(true);}
  return await route(request,env);
 }catch(e){return errorResponse(e);}
}};
