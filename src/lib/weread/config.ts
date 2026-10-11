import {getCloudflareContext} from '@opennextjs/cloudflare';
export async function wereadEnabled(){
 try{const {env}=await getCloudflareContext({async:true});return (env as unknown as Record<string,unknown>).WEREAD_IMPORT_ENABLED==='true';}
 catch{return process.env.WEREAD_IMPORT_ENABLED==='true';}
}
