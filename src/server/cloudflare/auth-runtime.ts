import {DurableObject} from 'cloudflare:workers';
import type {Env} from './env';
import type {Actor,SessionView} from './protocol';
import {createAuth,coordinator} from './auth';
import {SerialQueue} from './queue';
import {AuthRate} from './auth-rate';
import {requireAdmin} from './auth-guard';
import {accountInput,adminBooksPage} from './admin';
import {one,read} from './db';
import {body,assertOrigin} from './security';
import {fail,json,errorResponse} from './errors';
import {bootstrapAdministrator} from './account-control';

const routes=new Set(['sign-in/email','sign-in/anonymous','sign-out','change-password']);
export class AuthRuntime extends DurableObject<Env>{
 private auth;private queue=new SerialQueue();private rate:AuthRate;
 constructor(ctx:DurableObjectState,env:Env){super(ctx,env);this.auth=createAuth(env);this.rate=new AuthRate(ctx.storage);}
 // Read-only resolution bypasses the write queue: Coordinator can call it while an auth mutation awaits a reservation.
 private async validated(request:Request){
  const session=await this.auth.api.getSession({headers:request.headers,query:{disableCookieCache:true,disableRefresh:true}});
  if(!session)return null;
  const user=await one<{banned:number;role:string}>(this.env.DB,'SELECT banned,role FROM user WHERE id=?',[session.user.id]);
  if(!user||user.banned)return null;
  return session;
 }
 async resolveActor(request:Request):Promise<Actor|null>{const s=await this.validated(request);return s?{userId:s.user.id,sessionId:s.session.id,isAnonymous:!!s.user.isAnonymous,role:s.user.role==='admin'?'admin':'user'}:null;}
 async consumeMusicRate(userId:string,action:string,limit:number,window:number){return this.rate.claim(`music:${userId}:${action}`,limit,Date.now(),window);}
 async consumeBookLookupRate(userId:string){return this.rate.claim(`isbn:${userId}`,20,Date.now(),60000);}
 async claimOpenLibraryRequest(){return this.rate.claim('open-library:upstream',1,Date.now(),1000);}
 async claimIsbnFallbackRequest(isbn:string){const now=Date.now(),book=this.rate.claim('isbn:jisu:'+isbn,1,now,20000);return book.allowed?this.rate.claim('isbn:jisu:budget',100,now,86400000):book;}
 async session(request:Request):Promise<SessionView>{const s=await this.validated(request);return s?{user:{id:s.user.id,email:s.user.isAnonymous?null:s.user.email,emailVerified:s.user.emailVerified,isAnonymous:!!s.user.isAnonymous,role:s.user.role==='admin'?'admin':'user'},expiresAt:new Date(s.session.expiresAt).toISOString()}:null;}
 async fetch(request:Request):Promise<Response>{
  try{
   const path=new URL(request.url).pathname;
   if(path==='/api/session')return json(await this.session(request));
   return await this.queue.enqueue(async()=>{
    assertOrigin(request,this.env);
    const action=path.replace('/api/auth/','');
    if(!routes.has(action))fail('AUTH_METHOD_DISABLED',403);
    if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
    const input=await body<Record<string,unknown>>(request);
    // Trust the platform-provided header only; the outer Worker removes forwarded headers.
    const ip=request.headers.get('cf-connecting-ip')||'local';
    if(action==='sign-in/email'){
     if(typeof input.email!=='string'||typeof input.password!=='string')fail('INVALID_CREDENTIALS',401);
     input.email=input.email.trim().toLowerCase();this.rate.consume(`login-ip:${ip}`,30);this.rate.consume(`login-email:${input.email}`,10);
    }
    if(action==='sign-in/anonymous')this.rate.consume(`guest:${ip}`,10);
    if(action==='change-password')input.revokeOtherSessions=true;
    const previous=await this.resolveActor(new Request(request.url,{headers:request.headers}));
    const previousIds=previous?await read<{id:string}>(this.env.DB,{sql:'SELECT id FROM session WHERE userId=?',params:[previous.userId]}):[];
    const reservation=await coordinator(this.env).reserveAccountChange(new Request(request.url,{headers:request.headers}));
    try{
     const headers=new Headers(request.headers);
     // An expired cookie must not let a nested session lookup append deletion cookies after successful sign-in.
     if(!reservation&&action.startsWith('sign-in/'))headers.delete('cookie');
     const forwarded=new Request(request.url,{method:'POST',headers,body:JSON.stringify(input)});
     const response=await this.auth.handler(forwarded);
     if(!response.ok&&action==='sign-in/email')return json({error:{code:'INVALID_CREDENTIALS',message:'邮箱或密码不正确。',retryable:false}},401);
     if(reservation&&response.ok&&!(await coordinator(this.env).verifyAccountChange(reservation.userId,reservation.nonce))){
      // Never release a late session: identify it through the signed cookie and revoke it.
      const headers=new Headers(request.headers);headers.set('cookie',response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '));
      const late=await this.auth.api.getSession({headers,query:{disableCookieCache:true,disableRefresh:true}});
      if(late)await this.env.DB.prepare('DELETE FROM session WHERE id=?').bind(late.session.id).run();
      fail('AUTH_CHANGE_EXPIRED',409,true);
     }
     // Better Auth's handler body contains a token; the browser only needs cookies and status.
     if(response.ok){if(previous)await this.env.DB.batch([this.env.DB.prepare('DELETE FROM music_generations WHERE user_id=?').bind(previous.userId),this.env.DB.prepare('DELETE FROM music_challenges WHERE user_id=?').bind(previous.userId)]);await coordinator(this.env).closeSessions(previousIds.map(s=>s.id));const headers=new Headers(response.headers);headers.set('cache-control','no-store');return new Response(JSON.stringify({ok:true}),{status:response.status,headers});}
     return response;
    }finally{if(reservation)await coordinator(this.env).finishAccountChange(reservation.userId,reservation.nonce);}
   });
  }catch(e){return errorResponse(e);}
 }
 async adminAction(request:Request):Promise<Response>{
  try{return await this.queue.enqueue(async()=>{
   const path=new URL(request.url).pathname;
   if(request.method!=='GET')assertOrigin(request,this.env);
   if(path==='/api/admin/bootstrap'){
    if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
    if(!this.env.ADMIN_BOOTSTRAP_SECRET||request.headers.get('x-bootstrap-secret')!==this.env.ADMIN_BOOTSTRAP_SECRET)fail('FORBIDDEN',403);
    const input=accountInput(await body(request));
    // Library creates an ordinary account first. Only the atomic close+promotion gives authority.
    const user=await bootstrapAdministrator(this.env.DB,async()=>{const {user}=await this.auth.api.createUser({body:{...input,role:'user'}});return user;});
    return json({id:user.id,email:user.email},201);
   }
   const actor=requireAdmin(await this.resolveActor(request));
   if(path==='/api/admin/books'&&request.method==='GET')return json(await adminBooksPage(this.env.DB,new URL(request.url)));
   const deletion=/^\/api\/admin\/(books|users)\/([^/]+)\/delete$/.exec(path);
   if(deletion&&request.method==='POST'){
    const input=await body<Record<string,unknown>>(request);
    const result=await coordinator(this.env).adminDelete(new Request(request.url,{headers:request.headers}),deletion[1] as 'books'|'users',deletion[2],input.confirmation);
    if(deletion[1]==='users')this.rate.forgetUser(deletion[2],String(input.confirmation));
    return json(result);
   }
   if(path==='/api/admin/users'&&request.method==='GET'){
    const page=Math.max(1,Math.min(10000,Number(new URL(request.url).searchParams.get('page'))||1));
    const users=await read(this.env.DB,{sql:'SELECT id,email,name,role,banned AS disabled FROM user WHERE COALESCE(isAnonymous,0)=0 ORDER BY createdAt,id LIMIT 20 OFFSET ?',params:[(page-1)*20]});
    return json({items:users,page,total:(await one<{n:number}>(this.env.DB,'SELECT COUNT(*) n FROM user WHERE COALESCE(isAnonymous,0)=0'))?.n||0});
   }
   if(path==='/api/admin/users'&&request.method==='POST'){
    const input=accountInput(await body(request));const {user}=await this.auth.api.createUser({headers:request.headers,body:{...input,role:'user'}});
    await this.env.DB.batch([this.env.DB.prepare('UPDATE user SET emailVerified=1 WHERE id=?').bind(user.id),this.audit(actor.userId,user.id,'create')]);
    return json({id:user.id,email:user.email},201);
   }
   const match=/^\/api\/admin\/users\/([^/]+)\/(status|password)$/.exec(path);
   if(!match||request.method!=='POST')fail('NOT_FOUND',404);
   const id=match[1];if(id===actor.userId)fail('CANNOT_CHANGE_SELF',409);
   const target=await one<{role:string}>(this.env.DB,'SELECT role FROM user WHERE id=?',[id]);if(!target)fail('NOT_FOUND',404);if(target.role==='admin')fail('FORBIDDEN',403);
   const input=await body<Record<string,unknown>>(request);
   const targetSessions=await read<{id:string}>(this.env.DB,{sql:'SELECT id FROM session WHERE userId=?',params:[id]});
   if(match[2]==='status'){
    if(typeof input.disabled!=='boolean')fail('INVALID_INPUT');
    if(input.disabled)await this.auth.api.banUser({headers:request.headers,body:{userId:id}});else await this.auth.api.unbanUser({headers:request.headers,body:{userId:id}});
   }else{
    if(typeof input.password!=='string'||input.password.length<12||input.password.length>128)fail('INVALID_INPUT');
    await this.auth.api.setUserPassword({headers:request.headers,body:{userId:id,newPassword:input.password}});
   }
   await this.env.DB.batch([this.env.DB.prepare('DELETE FROM session WHERE userId=?').bind(id),this.audit(actor.userId,id,match[2])]);
   await coordinator(this.env).revokeUser(id);
   await coordinator(this.env).closeSessions(targetSessions.map(s=>s.id));
   return json({ok:true});
  });}catch(e){return errorResponse(e);}
 }
 private audit(actor:string,target:string,action:string){return this.env.DB.prepare('INSERT INTO admin_audit(id,actor_id,target_id,action,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),actor,target,action,Date.now());}
}
