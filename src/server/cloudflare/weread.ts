import {handleWereadPreview} from '../../lib/weread/preview-handler';
import {loadWereadPreview} from '../../lib/weread/client';
import type {Env} from './env';
import type {Actor} from './protocol';
import {authRuntime} from './auth';
export function handleWereadRequest(request:Request,env:Env,allowPreview:(actor:Actor)=>Promise<void>){
 return handleWereadPreview(request,{enabled:env.WEREAD_IMPORT_ENABLED==='true',origin:env.APP_ORIGIN,resolveActor:r=>authRuntime(env).resolveActor(r),allowPreview,load:loadWereadPreview});
}
