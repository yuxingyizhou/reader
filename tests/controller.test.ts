import { describe, it, expect } from 'vitest';
import { ReadingController, readingIntent } from '../src/lib/reading-controller';
import type { Snapshot, ReadingAction } from '../src/lib/types';
const fixture = (): Snapshot => ({room:{id:'room',name:'共读',capacity:10,visibility:'public',ownerId:null,occupied:1},seats:[],visit:{id:'visit',epoch:'epoch',seq:0,seatNo:1,state:'reading',lastActivityAt:new Date(0).toISOString(),idlePromptAt:null,seconds:0},serverNow:new Date(0).toISOString(),visitSeconds:0});
describe('reading controller authoritative ACKs',()=>{
 it('keeps the exact private note for an uncertain finish and rejects changing its retry',async()=>{let fail=true;const seen:unknown[][]=[];const c=new ReadingController({command:async(...args)=>{seen.push(args);if(fail)throw new Error('network');return {...fixture(),visit:null,visitSeconds:15};}},fixture());await expect(c.send('leave',undefined,false,'原始笔记')).rejects.toThrow('network');await expect(c.send('leave',undefined,false,'改变的笔记')).rejects.toThrow('SEQ_CONFLICT');fail=false;await c.send('leave',undefined,false,'原始笔记');expect(seen).toHaveLength(2);expect(seen[0]).toEqual(seen[1]);expect(seen[1][6]).toBe('原始笔记');});
 it('discards an oversized note rejection so the user can finish without a note',async()=>{let first=true;const c=new ReadingController({command:async()=>{if(first){first=false;throw new Error('NOTE_TOO_LONG');}return {...fixture(),visit:null,visitSeconds:15};}},fixture());await expect(c.send('leave',undefined,false,'字'.repeat(6001))).rejects.toThrow('NOTE_TOO_LONG');await c.send('leave',undefined,false,'');expect(c.value.snapshot?.visit).toBeNull();});
 it('retries an uncertain blank finish with the same body and sequence',async()=>{
  let fail=true;const seen:unknown[][]=[];
  const c=new ReadingController({command:async(...args)=>{seen.push(args);if(fail)throw new Error('network');return {...fixture(),visit:null,visitSeconds:15};}},fixture());
  await expect(c.send('leave',undefined,false,'')).rejects.toThrow('network');
  await expect(c.send('leave',undefined,false,'后来补的笔记')).rejects.toThrow('SEQ_CONFLICT');
  fail=false;await c.send('leave',undefined,false,'');expect(seen).toHaveLength(2);expect(seen[0]).toEqual(seen[1]);expect(seen[1][6]).toBe('');
 });
 it('a retried uncertain leave succeeds and keeps its confirmed result',async()=>{
  let first=true;const seen:number[]=[];
  const c=new ReadingController({command:async(_id,_epoch,seq)=>{seen.push(seq);if(first){first=false;throw new Error('network');}return {...fixture(),visit:null,visitSeconds:15};}},fixture());
  await expect(c.send('leave')).rejects.toThrow('network');await c.send('leave');expect(seen).toEqual([1,1]);expect(c.value.snapshot?.visitSeconds).toBe(15);
 });
 it('coalesces pending heartbeats instead of accumulating commands',async()=>{
  let resolve!:(s:Snapshot)=>void;let calls=0;const c=new ReadingController({command:()=>{calls++;return new Promise(r=>resolve=r);}},fixture());
  const jobs=Array.from({length:100},()=>c.send('heartbeat'));await Promise.resolve();resolve({...fixture(),visit:{...fixture().visit!,seq:1}});await Promise.all(jobs);expect(calls).toBe(1);
 });
 it('bounds queued interactive commands',async()=>{
  let resolve!:(s:Snapshot)=>void;const c=new ReadingController({command:()=>new Promise(r=>resolve=r)},fixture());
  const first=c.send('rest');const queued=Array.from({length:16},()=>c.send('move',2).catch(e=>e.message));await Promise.resolve();
  await expect(c.send('leave')).rejects.toThrow('QUEUE_FULL');c.dispose();resolve(fixture());await first;await Promise.all(queued);
 });
 it('authorization loss ends the local visit and marks it offline',async()=>{
  const c=new ReadingController({command:async()=>{throw new Error('INVITE_INVALID');}},fixture());await expect(c.send('heartbeat')).rejects.toThrow('INVITE_INVALID');expect(c.value.snapshot?.visit).toBeNull();expect(c.value.connection).toBe('offline');
 });
 it('serializes rapid commands and derives each sequence from acknowledged state',async()=>{
  let snap=fixture(); const seen:number[]=[];
  const t={command:async(_id:string,_epoch:string,seq:number,action:ReadingAction)=>{await new Promise(r=>setTimeout(r,5));seen.push(seq);snap={...snap,visit:{...snap.visit!,seq,state:action==='rest'?'resting':'reading'}};return snap;}};
  const c=new ReadingController(t,fixture());await Promise.all([c.send('rest'),c.send('resume')]);
  expect(seen).toEqual([1,2]);expect(c.value.snapshot?.visit?.state).toBe('reading');
 });
 it('retains exact command after uncertain network failure, without advancing confirmed time',async()=>{
  const seen:{seq:number;action:string}[]=[];let fail=true;
  const c=new ReadingController({command:async(_id,_epoch,seq,action)=>{seen.push({seq,action});if(fail)throw new Error('network');return {...fixture(),visit:{...fixture().visit!,seq},visitSeconds:15};}},fixture());
  await expect(c.send('heartbeat')).rejects.toThrow('network');expect(c.value.connection).toBe('offline');expect(c.value.snapshot?.visitSeconds).toBe(0);
  fail=false;await c.retry();expect(seen).toEqual([{seq:1,action:'heartbeat'},{seq:1,action:'heartbeat'}]);expect(c.value.snapshot?.visitSeconds).toBe(15);
 });
 it('cannot continue when ACK shows ended/taken-over visit',async()=>{
  const c=new ReadingController({command:async()=>({...fixture(),visit:null})},fixture());await c.send('heartbeat');await expect(c.send('move',2)).rejects.toThrow('VISIT_ENDED');
 });
 it('an occupied-seat rejection does not block the next valid command',async()=>{
  let first=true;const actions:string[]=[];
  const c=new ReadingController({command:async(_id,_epoch,seq,action)=>{actions.push(action);if(first){first=false;throw new Error('SEAT_TAKEN');}return {...fixture(),visit:{...fixture().visit!,seq,state:'resting'}};}},fixture());
  await expect(c.send('move',2)).rejects.toThrow('SEAT_TAKEN');await c.send('rest');expect(actions).toEqual(['move','rest']);expect(c.value.connection).toBe('connected');
 });
 it('ignores an older full snapshot arriving after a newer acknowledged command',async()=>{
  const c=new ReadingController({command:async()=>({...fixture(),visit:{...fixture().visit!,seq:1},visitSeconds:15})},fixture());await c.send('heartbeat');c.resync(fixture());expect(c.value.snapshot?.visitSeconds).toBe(15);
 });
 it('a displaced reader never adopts a new epoch from a room snapshot',()=>{
  const c=new ReadingController({command:async()=>fixture()},fixture());c.resync({...fixture(),visit:{...fixture().visit!,epoch:'replacement'}});expect(c.value.snapshot?.visit).toBeNull();expect(c.value.error).toBe('STALE_EPOCH');
 });
 it('hides immediately and only treats sustained blur as resting',()=>{
  expect(readingIntent(true,0)).toBe('rest');expect(readingIntent(false,14999)).toBe('reading');expect(readingIntent(false,15000)).toBe('rest');
 });
 it('does not publish late ACK after disposal',async()=>{
  let resolve!:(s:Snapshot)=>void;const c=new ReadingController({command:()=>new Promise(r=>resolve=r)},fixture());const work=c.send('heartbeat');await Promise.resolve();c.dispose();resolve({...fixture(),visitSeconds:15});await work;expect(c.value.snapshot?.visitSeconds).toBe(0);
 });
});
