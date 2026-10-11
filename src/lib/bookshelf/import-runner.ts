import type {ImportBatchRow,PendingImport,ImportBatchResult,ImportProgress} from './types';
export async function runShelfImport(rows:ImportBatchRow[],pending:PendingImport|null,send:(id:string,rows:ImportBatchRow[])=>Promise<ImportBatchResult>,signal:AbortSignal,onProgress:(p:ImportProgress)=>void):Promise<ImportProgress>{
 if(rows.length>500)throw Error('TOO_MANY_ITEMS');
 let p:ImportProgress={...(pending?.prior||{added:0,updated:0,skipped:0}),completed:pending?.offset||0,total:rows.length,pending};
 while(p.completed<rows.length&&!signal.aborted){
  let next=rows.slice(p.completed,p.completed+50);
  // PostgreSQL jsonb adds separator spaces: leave a margin below its 512 KiB cap.
  while(next.length>1&&new TextEncoder().encode(JSON.stringify(next)).byteLength>500000)next=next.slice(0,-1);
  if(new TextEncoder().encode(JSON.stringify(next)).byteLength>500000)throw Error('PAYLOAD_TOO_LARGE');
  const batch=p.pending||{requestId:crypto.randomUUID(),rows:next,offset:p.completed,prior:{added:p.added,updated:p.updated,skipped:p.skipped}};
  p={...p,pending:batch};onProgress(p);
  try {const result=await send(batch.requestId,batch.rows);if(signal.aborted)return p;
   p={added:p.added+result.added,updated:p.updated+result.updated,skipped:p.skipped+result.skipped,completed:batch.offset+batch.rows.length,total:rows.length,pending:null};onProgress(p);
  }catch{return p;}
 }
 return p;
}
