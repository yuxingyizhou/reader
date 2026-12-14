import {expect,it} from 'vitest';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHarness} from './harness';
import {executeReading,bootstrapProfile} from '../../../src/server/cloudflare/reading/reading';
import type {Actor} from '../../../src/server/cloudflare/protocol';
import type {Snapshot} from '../../../src/lib/types';
it('measures actual D1 heartbeat write metadata against the ten-reader daily projection',async()=>{
 const h=await createHarness();try{
 const actor:Actor={userId:'budget-reader',sessionId:'budget-session',isAnonymous:false,role:'user'};await bootstrapProfile(h.db,actor,1000);
 await h.db.prepare('INSERT INTO books(id,title,author,identity_key,created_at) VALUES(?,?,?,?,?)').bind('budget-book','预算书','作者','budget-book',0).run();
 const joined=await executeReading(h.db,actor,{method:'join_book_session',args:{p_room_id:'00000000-0000-4000-8000-000000000001',p_client_id:'budget-tab',p_book_id:'budget-book'}},1000) as Snapshot;
 let writes=0,reads=0;const db=new Proxy(h.db,{get(target,key){if(key==='batch')return async(statements:D1PreparedStatement[])=>{const results=await target.batch(statements);for(const r of results){writes+=r.meta.rows_written;reads+=r.meta.rows_read;}return results;};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
 for(let seq=1;seq<=8;seq++)await executeReading(db,actor,{method:'reading_command',args:{p_visit_id:joined.visit!.id,p_epoch:joined.visit!.epoch,p_seq:seq,p_action:'heartbeat',p_activity:true}},1000+seq*15000);
 await mkdir('artifacts',{recursive:true});
 await writeFile('artifacts/d1-budget.json',JSON.stringify({confirmedHeartbeats:8,batchRowsWritten:writes,batchRowsRead:reads,twoHourTenReaderProjectedWrites:writes/8*4800},null,2));
 expect(writes/8*4800).toBeLessThanOrEqual(70000);
 }finally{await h.dispose();}
});
