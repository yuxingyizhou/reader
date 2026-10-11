import type {Env} from './env';
import {fail} from './errors';
export async function sendAccountEmail(env:Env,mail:{to:string;subject:string;html:string}):Promise<void>{
 if(env.MAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.EMAIL_FROM)fail('MAIL_NOT_CONFIGURED',503);
 try{
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${env.RESEND_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({...mail,from:env.EMAIL_FROM}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)fail('MAIL_FAILED',503,true);
 }catch{fail('MAIL_FAILED',503,true);}
}
