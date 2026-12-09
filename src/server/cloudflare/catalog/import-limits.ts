import type {ImportBatchRow} from '../../../lib/bookshelf/types';
export const IMPORT_LIMITS={maxRows:50,maxBytes:500000,maxStatements:35,maxBindings:100} as const;
// Includes method/args keys and the maximum 100-character request ID, even with Unicode escaping.
const RPC_OVERHEAD_BYTES=1024;
/** Shared browser/server planner. Bulk json_each uses at most five bindings per statement. */
export function planImportBatch(rows:ImportBatchRow[]){
 let count=Math.min(IMPORT_LIMITS.maxRows,rows.length);
 while(count>0&&new TextEncoder().encode(JSON.stringify(rows.slice(0,count))).length+RPC_OVERHEAD_BYTES>IMPORT_LIMITS.maxBytes)count--;
 return {count,queryCount:16,maxBindings:5,bytes:new TextEncoder().encode(JSON.stringify(rows.slice(0,count))).length};
}
