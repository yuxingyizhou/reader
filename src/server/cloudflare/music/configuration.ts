import type {Env} from '../env';
import type {MusicConfigurationError} from '../../../lib/music/types';
import {DomainError} from '../errors';
import {musicApiBase} from './upstream';
import {musicCryptoKey} from './vault';

// Return only fixed diagnostic codes. Never expose secret values or decoded key material.
export async function musicConfiguration(env:Env):Promise<{enabled:boolean;configurationError?:MusicConfigurationError}>{
 if(env.MUSIC_ENABLED!=='true')return {enabled:false,configurationError:'MUSIC_UNCONFIGURED'};
 if(!env.MUSIC_CREDENTIAL_KEY?.trim())return {enabled:false,configurationError:'MUSIC_CREDENTIAL_KEY_MISSING'};
 if(!env.NETEASE_API_BASE?.trim())return {enabled:false,configurationError:'MUSIC_API_BASE_MISSING'};
 try{musicApiBase(env.NETEASE_API_BASE);await musicCryptoKey(env.MUSIC_CREDENTIAL_KEY);return {enabled:true};}
 catch(error){if(error instanceof DomainError&&(error.code==='MUSIC_API_BASE_INVALID'||error.code==='MUSIC_CREDENTIAL_KEY_INVALID'))return {enabled:false,configurationError:error.code};throw error;}
}
