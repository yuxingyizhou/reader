import {betterAuth} from 'better-auth';
import {authOptions} from './auth-options';
import type {Env} from './env';
import type {Actor,SessionView} from './protocol';
import type {ReadingCoordinator} from './coordinator';
import type {RateResult} from './auth-rate';
export function createAuth(env:Env){return betterAuth(authOptions(env.DB,env.APP_ORIGIN,env.AUTH_SECRET));}
type AuthPort={fetch:(request:Request)=>Promise<Response>;resolveActor:(request:Request)=>Promise<Actor|null>;session:(request:Request)=>Promise<SessionView>;adminAction:(request:Request)=>Promise<Response>;consumeMusicRate:(userId:string,action:string,limit:number,window:number)=>Promise<RateResult>;consumeBookLookupRate:(userId:string)=>Promise<RateResult>;claimOpenLibraryRequest:()=>Promise<RateResult>;claimIsbnFallbackRequest:(isbn:string)=>Promise<RateResult>};
export function authRuntime(env:Env){return env.AUTH_RUNTIME.get(env.AUTH_RUNTIME.idFromName('auth-v1')) as unknown as AuthPort;}
export function coordinator(env:Env){return env.READING_COORDINATOR.get(env.READING_COORDINATOR.idFromName('reading-v1')) as unknown as Pick<ReadingCoordinator,'reserveAccountChange'|'verifyAccountChange'|'finishAccountChange'|'revokeUser'|'execute'|'fetch'|'closeSessions'|'adminDelete'|'readerFileAction'|'readerFileFailure'|'readerFileSweep'|'readerStateAction'|'libraryAction'|'jevRecommend'|'rssPreview'>;}
