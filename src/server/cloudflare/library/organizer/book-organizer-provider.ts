import type {OrganizerTerm} from '../../../../lib/library/book-organizer';
export type {OrganizerProvider,OrganizerTerm} from '../../../../lib/library/book-organizer';
type Message={role:'system'|'user';content:string};
export const DEEPSEEK_BASE='https://api.deepseek.com';
export const connectionPrompt:Message[]=[{role:'user',content:'Reply with OK.'}];

export function organizerEndpoint(provider:unknown,base:unknown,approvedHosts=''){
 if(provider==='deepseek')return DEEPSEEK_BASE+'/chat/completions';
 if(provider!=='compatible'||typeof base!=='string'||base.length>500)throw Error('ORGANIZER_ENDPOINT');
 let url:URL;
 try{url=new URL(base);}catch{throw Error('ORGANIZER_ENDPOINT');}
 const hosts=new Set(['api.openai.com',...approvedHosts.split(',').map(host=>host.trim().toLowerCase())]);
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||
   !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(url.hostname)||!hosts.has(url.hostname)||
   /(?:\.localhost|\.local|\.internal)$/.test(url.hostname))throw Error('ORGANIZER_ENDPOINT');
 url.pathname=url.pathname.replace(/\/+$/,'')+'/chat/completions';
 return url.href;
}

export async function limitedOrganizerJson(response:Response,limit:number):Promise<unknown>{
 if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit){
  await response.body?.cancel();
  throw Error('ORGANIZER_UPSTREAM');
 }
 const reader=response.body.getReader(), decoder=new TextDecoder();
 let size=0, value='';
 try{
  for(;;){
   const chunk=await reader.read();
   if(chunk.done)break;
   size+=chunk.value.byteLength;
   if(size>limit){await reader.cancel();throw Error('ORGANIZER_UPSTREAM');}
   value+=decoder.decode(chunk.value,{stream:true});
  }
  return JSON.parse(value+decoder.decode());
 }catch{throw Error('ORGANIZER_UPSTREAM');}
 finally{reader.releaseLock();}
}

export async function organizerChat(endpoint:string,key:string,model:string,messages:Message[],fetcher=fetch){
 try{
  const response=await fetcher(endpoint,{
   method:'POST',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20_000),
   headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
   body:JSON.stringify({model,messages,stream:false,max_tokens:1100,
    ...(messages.length>1?{response_format:{type:'json_object'}}:{}),
    ...(endpoint.startsWith("https://api.deepseek.com/")?{thinking:{type:"disabled"}}:{})}),
  });
  const answer=await limitedOrganizerJson(response,96_000) as {choices?:{message?:{content?:unknown}}[]};
  const result=answer?.choices?.[0]?.message?.content;
  if(typeof result!=='string'||!result.trim()||result.length>4000)throw Error('ORGANIZER_OUTPUT');
  return result.trim();
 }catch(error){
  if(error instanceof Error&&error.message==='ORGANIZER_OUTPUT')throw error;
  throw Error('ORGANIZER_UPSTREAM');
 }
}

export function organizerChoice(raw:string,vocabulary:OrganizerTerm[],evidence:string[]=[]){
 let parsed:unknown;
 try{parsed=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{throw Error('ORGANIZER_OUTPUT');}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('ORGANIZER_OUTPUT');
 const value=parsed as Record<string,unknown>;
 if(Object.keys(value).some(key=>!['categoryId','tagIds','intro','evidenceIds','needsReview'].includes(key))||!Array.isArray(value.tagIds)||value.tagIds.length>5||
  new Set(value.tagIds).size!==value.tagIds.length)throw Error('ORGANIZER_OUTPUT');
 const terms=new Map(vocabulary.map(term=>[term.id,term]));
 if(value.categoryId!==null&&(typeof value.categoryId!=='string'||terms.get(value.categoryId)?.kind!=='category'))throw Error('ORGANIZER_OUTPUT');
 if(value.tagIds.some(id=>typeof id!=='string'||!terms.has(id)||terms.get(id)?.kind==='category'))throw Error('ORGANIZER_OUTPUT');
 const ids=value.evidenceIds??[];
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!evidence.includes(id))||new Set(ids).size!==ids.length||
   (value.needsReview!==undefined&&typeof value.needsReview!=='boolean'))throw Error('ORGANIZER_OUTPUT');
 const intro=value.intro;
 if(intro!=null&&(typeof intro!=='string'||!ids.length||!intro.trim()||Array.from(intro).length>300||/https?:|<[^>]+>/i.test(intro)))throw Error('ORGANIZER_OUTPUT');
 if(value.needsReview)return {categoryId:null,tagIds:[]};
 return {...(intro?{intro:intro.trim(),evidenceIds:ids}:{}),categoryId:value.categoryId as string|null,tagIds:value.tagIds as string[]};
}
