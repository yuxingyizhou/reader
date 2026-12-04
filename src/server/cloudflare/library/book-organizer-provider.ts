export type OrganizerProvider='compatible'|'deepseek';
export type OrganizerTerm={id:string;kind:'topic'|'genre';label:string;definition:string};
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
   body:JSON.stringify({model,messages,stream:false}),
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

export function organizerChoice(raw:string,evidence:string|null,vocabulary:OrganizerTerm[]){
 let parsed:unknown;
 try{parsed=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{throw Error('ORGANIZER_OUTPUT');}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('ORGANIZER_OUTPUT');
 const value=parsed as Record<string,unknown>;
 if(Object.keys(value).some(key=>key!=='useExcerpt'&&key!=='tagIds')||typeof value.useExcerpt!=='boolean'||
    !Array.isArray(value.tagIds)||(value.useExcerpt&&!evidence))throw Error('ORGANIZER_OUTPUT');
 const allowed=new Set(vocabulary.map(term=>term.id));
 const tagIds=[...new Set(value.tagIds)];
 if(tagIds.length>20||tagIds.some(id=>typeof id!=='string'||!allowed.has(id)))throw Error('ORGANIZER_OUTPUT');
 return {intro:value.useExcerpt?evidence:null,tagIds:tagIds as string[]};
}
