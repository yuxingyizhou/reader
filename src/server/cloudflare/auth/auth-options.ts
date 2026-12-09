import type {BetterAuthOptions} from 'better-auth';
import {anonymous,admin} from 'better-auth/plugins';
export function authOptions(database:BetterAuthOptions['database'],origin:string,secret:string){
 return {
  database,baseURL:origin,secret,trustedOrigins:[origin],
  emailAndPassword:{enabled:true,disableSignUp:true,minPasswordLength:12,maxPasswordLength:128},
  plugins:[anonymous({disableDeleteAnonymousUser:true}),admin()],
  session:{expiresIn:7*86400,cookieCache:{enabled:false}},
  advanced:{database:{generateId:()=>crypto.randomUUID()},useSecureCookies:origin.startsWith('https://'),defaultCookieAttributes:{httpOnly:true,sameSite:'lax'}},
  rateLimit:{enabled:false},telemetry:{enabled:false},logger:{level:'error'}
 } satisfies BetterAuthOptions;
}
