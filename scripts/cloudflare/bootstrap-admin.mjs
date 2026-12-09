import {pathToFileURL} from 'node:url';
/** Read JSON over stdin so secrets never enter command arguments or receipt files. */
export async function bootstrapAdmin(origin,input,fetcher=fetch){
 const url=new URL(origin);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('USE_HTTPS');
 if(!input.secret||!input.email||!input.name||!input.password)throw Error('MISSING_FIELDS');
 const response=await fetcher(new URL('/api/admin/bootstrap',url),{method:'POST',headers:{origin:url.origin,'content-type':'application/json','x-bootstrap-secret':input.secret},body:JSON.stringify({email:input.email,name:input.name,password:input.password}),signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error(`BOOTSTRAP_FAILED_${response.status}`);
 const result=await response.json();return {id:result.id,email:result.email};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{let raw='';for await(const chunk of process.stdin){raw+=chunk;if(raw.length>8192)throw Error('INPUT_TOO_LARGE');}const input=JSON.parse(raw);raw='';const result=await bootstrapAdmin(process.env.APP_ORIGIN,input);input.password='';input.secret='';console.log(`Administrator created: ${result.id}. Bootstrap is now closed.`);}
 catch{console.error('Bootstrap failed. Check HTTPS origin, input fields and server readiness. No password or secret was printed.');process.exitCode=1;}
}
