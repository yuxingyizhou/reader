import {routeWereadAnnual} from './weread-annual';
import type {Env} from '../env';
import {authRuntime,coordinator} from '../auth';
import {registered} from '../reader-file-state';
import {json,fail} from '../errors';
import {body,assertOrigin} from '../security';
import {libraryRead} from './service';
import {publicLibrary,publicCover} from './publications';
export async function routeLibrary(request:Request,env:Env):Promise<Response>{const u=new URL(request.url),path=u.pathname;
 if(path.startsWith('/api/public/library/')){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);const cover=/^\/api\/public\/library\/([a-f0-9-]{36})\/covers\/(\d+)$/.exec(path);if(cover)return publicCover(request,env,cover[1],Number(cover[2]));const m=/^\/api\/public\/library\/([a-f0-9-]{36})$/.exec(path);if(!m)fail('NOT_FOUND',404);return json(await publicLibrary(env.DB,m[1]));}
 if(path==='/api/library/weread/annual')return routeWereadAnnual(request,env);
 const actor=registered(await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers})));
 if(request.method!=='GET')assertOrigin(request,env);
 if(path==='/api/library/capabilities'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);return json({semanticSearch:{enabled:false,mode:'unconfigured'}});}
 if(path==='/api/library/search'){if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);await body(request);fail('SEMANTIC_SEARCH_UNCONFIGURED',503);}
 const match=/^\/api\/library\/entries\/([^/]+)\/details$/.exec(path),cm=/^\/api\/library\/content\/([^/]+)$/.exec(path);
 let action='',id='';const method=request.method;
 if(match){action='details';id=decodeURIComponent(match[1]);if(!['GET','PATCH'].includes(method))fail('METHOD_NOT_ALLOWED',405);}
 else if(cm){id=decodeURIComponent(cm[1]);action=method==='PATCH'?'content.update':method==='DELETE'?'content.delete':'';}
 else if(path==='/api/library/overview'&&method==='GET')action='overview';
 else if(path==='/api/library/export'&&method==='GET')action='export';
 else if(path==='/api/library/profile'&&['GET','PATCH'].includes(method))action='profile';
 else if(path==='/api/library/content'&&['GET','POST'].includes(method))action=method==='GET'?'content':'content.create';
 else if(path==='/api/library/publications/preview'&&method==='POST')return json(await libraryRead(env.DB,actor,'publication.preview',await body(request)));
 else if(path==='/api/library/publications')action=method==='GET'?'publication':method==='POST'?'publication.publish':method==='DELETE'?'publication.revoke':'';
 if(!action)fail('NOT_FOUND',404);
 const args:Record<string,unknown>=Object.fromEntries(u.searchParams);if(id)args.id=id;
 const data=method==='GET'?await libraryRead(env.DB,actor,action,args):await coordinator(env).libraryAction(new Request(request.url,{headers:request.headers}),action,id,await body(request));
 const response=json(data);response.headers.set('cache-control','private, no-store');return response;
}
