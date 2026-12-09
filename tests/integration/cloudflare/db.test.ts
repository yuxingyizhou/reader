import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {createHarness} from './harness';
import {commit,read} from '../../../src/server/cloudflare/db';
import {SerialQueue} from '../../../src/server/cloudflare/queue';

describe('real D1 transactions',()=>{
 let h:Awaited<ReturnType<typeof createHarness>>;
 beforeAll(async()=>{h=await createHarness();});afterAll(async()=>{await h?.dispose();});
 it('replays migrations without duplicating the default six-seat room',async()=>{
  await h.migrate();
  const rooms=await read<{capacity:number}>(h.db,{sql:'SELECT capacity FROM rooms WHERE id=?',params:['00000000-0000-4000-8000-000000000001']});
  expect(rooms).toEqual([{capacity:6}]);
 });
 it('binds text without treating it as SQL',async()=>{
  const input="x'; DROP TABLE rooms;--";
  expect(await read(h.db,{sql:'SELECT ? AS value',params:[input]})).toEqual([{value:input}]);
 });
 it('rolls back an entire invalid batch',async()=>{
  await expect(commit(h.db,{scope:'rollback',version:0,statements:[
   {sql:'INSERT INTO rate_limits(id,count,expires_at) VALUES(?,?,?)',params:['rolled-back',1,123]},
   {sql:'INSERT INTO no_such_table VALUES(?)',params:[1]}
  ],result:true,events:[]})).rejects.toThrow();
  expect(await read(h.db,{sql:'SELECT * FROM rate_limits WHERE id=?',params:['rolled-back']})).toEqual([]);
 });
 it('allows only one commit at a particular durable version',async()=>{
  const mutation=(id:string)=>({scope:'race',version:0,statements:[{sql:'INSERT INTO rate_limits(id,count,expires_at) VALUES(?,?,?)',params:[id,1,123]}],result:id,events:[]});
  const results=await Promise.allSettled([commit(h.db,mutation('race-a')),commit(h.db,mutation('race-b'))]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(await read(h.db,{sql:"SELECT id FROM rate_limits WHERE id IN (?,?)",params:['race-a','race-b']})).toHaveLength(1);
 });
 it('enforces both active-user and occupied-seat uniqueness',async()=>{
  const sql='INSERT INTO reading_visits(id,user_id,room_id,client_id,epoch,seat_no,state,started_at,last_tick,last_activity,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?,?)';
  const row=(id:string,user:string,seat:number)=>h.db.prepare(sql).bind(id,user,'00000000-0000-4000-8000-000000000001','tab','epoch',seat,'reading',0,0,0,45000).run();
  await row('visit-a','user-a',1);
  await expect(row('visit-b','user-a',2)).rejects.toThrow();
  await expect(row('visit-c','user-c',1)).rejects.toThrow();
 });
 it('reports actual metered D1 rows',async()=>{
  const result=await h.db.prepare('SELECT * FROM rooms').all();
  expect(result.meta.rows_read).toBeGreaterThan(0);
 });
});

it('serializes across await and refuses queue overflow',async()=>{
 const q=new SerialQueue(2);let release!:()=>void;const order:string[]=[];
 const first=q.enqueue(async()=>{order.push('a');await new Promise<void>(r=>{release=r;});order.push('b');});
 await Promise.resolve();
 const second=q.enqueue(async()=>{order.push('c');});
 await expect(q.enqueue(async()=>undefined)).rejects.toThrow('BUSY');
 expect(order).toEqual(['a']);release();await Promise.all([first,second]);expect(order).toEqual(['a','b','c']);
});
