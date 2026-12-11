import {wereadEnabled} from '../../lib/weread/config';
import {routeLibrary} from './library/router';
import {routeSeries} from './series/router';
import type {Env} from './env';
import {json,fail,errorResponse} from './errors';
import {authRuntime,coordinator} from './auth/auth';
import {ready,configuredEnv} from './health';
import {assertOrigin} from './security';
import {routeBookCovers} from './book-covers/router';
import {routeReaderFiles} from './reader/reader-files';
import {routeReaderState} from './reader/reader-state';
import {routeMusic} from './music/router';
import {routeIsbnLookup} from './catalog/open-library';
export async function route(request:Request,env:Env):Promise<Response>{try{
 const headers=new Headers(request.headers);for(const key of ['authorization','forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','x-real-ip','x-user-id','x-role'])headers.delete(key);
 request=new Request(request,{headers});
 const path=new URL(request.url).pathname;
 if(!path.startsWith('/api/')){const response=await env.ASSETS.fetch(request);if(!['/shelf-public','/shelf-public/'].includes(path))return response;const result=new Response(response.body,response);result.headers.delete('x-frame-options');const csp=(result.headers.get('content-security-policy')||'').split(';').filter(s=>!s.trim().startsWith('frame-ancestors')).join(';');result.headers.set('content-security-policy',`${csp}; frame-ancestors *`);return result;}
 if(path==='/api/healthz'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);return json({status:'ok'});}
 if(path==='/api/readyz'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);return await ready(env);}
 if(!configuredEnv(env))fail('UNCONFIGURED',503);
 if(path==='/api/series'||path.startsWith('/api/series/'))return await routeSeries(request,env);
 if(path.startsWith('/api/library/')||path.startsWith('/api/public/library/'))return await routeLibrary(request,env);
 if(path.startsWith('/api/book-covers/')||path==='/api/admin/covers'||path.startsWith('/api/admin/covers/'))return await routeBookCovers(request,env);
 if(['/api/reader/state','/api/reader/sync','/api/reader/recent'].includes(path))return await routeReaderState(request,env);
 if(path.startsWith('/api/reader/'))return await routeReaderFiles(request,env);
 if(path.startsWith('/api/music/netease/'))return await routeMusic(request,env);
 if(path==='/api/bookshelf/isbn')return await routeIsbnLookup(request,env);
 if(path==='/api/bookshelf/config'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);return json({registrationEnabled:false,mailEnabled:false,wereadImportEnabled:wereadEnabled(env)});}
 if(path==='/api/session'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);return json(await authRuntime(env).session(new Request(request.url,{headers:request.headers})));}
 if(path==='/api/rpc'||path==='/api/bookshelf/weread/preview'||/^\/api\/bookshelf\/weread\/sync\/(preview|commit)$/.test(path)){if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);return await coordinator(env).fetch(request);}
 if(/^\/api\/ws\/rooms\/[^/]+$/.test(path)){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);return await coordinator(env).fetch(request);}
 if(path.startsWith('/api/auth/')){if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);return await authRuntime(env).fetch(request);}
 if(/^\/api\/admin\/(bootstrap|users(?:\/[^/]+\/(?:status|password|delete))?|books(?:\/[^/]+\/delete)?)$/.test(path)){
  const list=['/api/admin/users','/api/admin/books'].includes(path)&&request.method==='GET';if(!list&&request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);if(!list)assertOrigin(request,env);return await authRuntime(env).adminAction(request);
 }
 fail('NOT_FOUND',404);
 }catch(e){return errorResponse(e);}}
