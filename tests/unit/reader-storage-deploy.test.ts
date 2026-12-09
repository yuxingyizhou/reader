import {it,expect} from 'vitest';
import {verifyReaderStorage} from '../../scripts/cloudflare/verify-reader-storage.mjs';
const config={r2_buckets:[{binding:'READER_FILES',bucket_name:'reader-epub-library'}]};
it('checks the configured bucket without creating or modifying remote resources',()=>{
 const calls:string[][]=[];verifyReaderStorage(config,(args:string[])=>{calls.push(args);return {status:0,stdout:'{"name":"reader-epub-library"}'};});expect(calls).toEqual([['r2','bucket','info','reader-epub-library','--json']]);
});
it('stops deployment on missing credentials, missing bucket, malformed response or wrong bucket',()=>{
 for(const result of [{status:1,stdout:''},{status:0,stdout:'oops'},{status:0,stdout:'{"name":"other"}'}])expect(()=>verifyReaderStorage(config,()=>result)).toThrow();expect(()=>verifyReaderStorage({},()=>({status:0}))).toThrow();
});
