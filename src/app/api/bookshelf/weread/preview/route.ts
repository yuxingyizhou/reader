import {createClient} from '@supabase/supabase-js';
import {handleWereadPreview} from '@/lib/weread/preview-handler';
import {loadWereadPreview} from '@/lib/weread/client';
import {wereadEnabled} from '@/lib/weread/config';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 const client=(token:string)=>createClient(url!,key!,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`},fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.any([request.signal,AbortSignal.timeout(5000)])})}});
 return handleWereadPreview(request,{enabled:Boolean(url&&key)&&await wereadEnabled(),
  validateUser:async token=>{const {data,error}=await client(token).auth.getUser(token);return error||!data.user?null:{id:data.user.id,isAnonymous:Boolean(data.user.is_anonymous)};},
  allowPreview:async token=>{const {error}=await client(token).rpc('claim_weread_preview');if(error)throw Error(error.message.includes('RATE_LIMITED')?'RATE_LIMITED':'UPSTREAM_INVALID');},load:loadWereadPreview});
}
