import {validIsbn} from './normalize';
import type {OpenLibraryResult} from './open-library';
export const ISBN_BATCH_LIMIT=20;
function canonical(value:string){if(value.length===13)return value;const base='978'+value.slice(0,9),sum=[...base].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0);return base+(10-sum%10)%10;}
export function parseIsbnBatch(input:string){
 const chunks=input.replace(/ISBN(?:-1[03])?\s*[:：]?\s*/gi,'').split(/[\n\r,，;；\t]+/),isbns:string[]=[],invalid:string[]=[];let duplicates=0;const seen=new Set<string>();
 for(const chunk of chunks){const joined=chunk.replace(/[\s-]/g,'').toUpperCase(),parts=validIsbn(joined)?[joined]:chunk.trim().split(/\s+/);for(const part of parts){const number=part.replace(/[\s-]/g,'').toUpperCase();if(!number)continue;if(!validIsbn(number)){invalid.push(part);continue;}const id=canonical(number);if(seen.has(id)){duplicates++;continue;}seen.add(id);isbns.push(id);}}
 if(!isbns.length&&!invalid.length)throw Error('EMPTY_ISBN_BATCH');if(isbns.length>ISBN_BATCH_LIMIT)throw Error('TOO_MANY_ISBNS');return {isbns,duplicates,invalid};
}
export type IsbnBatchResult={isbn:string;result:OpenLibraryResult|null;error:string|null};
export async function lookupIsbnBatch(isbns:string[],lookup:(isbn:string,signal:AbortSignal)=>Promise<OpenLibraryResult>,signal:AbortSignal,onResult:(row:IsbnBatchResult)=>void){
 let paused=false,completed=0;for(const isbn of isbns){if(signal.aborted)break;try{const result=await lookup(isbn,signal);if(signal.aborted)break;onResult({isbn,result,error:null});completed++;}catch(error){if(signal.aborted)break;const code=error instanceof Error?error.message:'OPEN_LIBRARY_UNAVAILABLE';onResult({isbn,result:null,error:code});completed++;if(/RATE_LIMITED|OPEN_LIBRARY_BUSY|ISBN_FALLBACK_BUSY/.test(code)){paused=true;break;}}}return {paused,completed,aborted:signal.aborted};
}
