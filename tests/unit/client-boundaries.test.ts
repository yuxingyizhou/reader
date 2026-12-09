import {describe,it,expect} from 'vitest';
import {createServer} from 'node:http';
import {boundedFetch} from '../../src/lib/bounded-fetch';
import {claimTabIdentity} from '../../src/lib/tab-identity';
import {liveSeats} from '../../src/lib/seat-lease';
import type {Snapshot} from '../../src/lib/types';
describe('browser network and identity boundaries',()=>{
 it('aborts an HTTP request that never responds',async()=>{
  const server=createServer(()=>{});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const port=(server.address() as {port:number}).port;
  try{await expect(boundedFetch(`http://127.0.0.1:${port}`,undefined,30)).rejects.toThrow();}finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
 });
 it('keeps identity across refresh but separates copied live tabs',async()=>{
  const factory=()=>new BroadcastChannel(`tab-test-${process.pid}`);
  const storage=(initial:string|null)=>{let value=initial;return {getItem:()=>value,setItem:(_k:string,v:string)=>{value=v;}};};
  const aStore=storage('copied-id');const a=await claimTabIdentity(aStore,factory);
  const bStore=storage(a.id);const b=await claimTabIdentity(bStore,factory);expect(b.id).not.toBe(a.id);a.close();b.close();
  const refreshed=await claimTabIdentity(aStore,factory);expect(refreshed.id).toBe(a.id);refreshed.close();
 });
 it('expires seats using elapsed time from server clock, despite local clock skew',()=>{
  const snap={serverNow:'2026-09-29T00:00:00Z',seats:[{seatNo:1,leaseUntil:'2026-09-29T00:00:45Z'},{seatNo:2,leaseUntil:'2026-09-29T00:00:10Z'}]} as Snapshot;
  expect(liveSeats(snap,1_000_000,1_009_999).map(s=>s.seatNo)).toEqual([1,2]);expect(liveSeats(snap,1_000_000,1_010_000).map(s=>s.seatNo)).toEqual([1]);expect(liveSeats(snap,1_000_000,1_045_000)).toEqual([]);
 });
 it('separates two simultaneously created documents with copied storage',async()=>{
  const factory=()=>new BroadcastChannel(`simultaneous-tabs-${process.pid}`);
  const storage=()=>({getItem:()=> 'same-id',setItem:()=>{}});
  const [a,b]=await Promise.all([claimTabIdentity(storage(),factory),claimTabIdentity(storage(),factory)]);
  try{expect(a.id).not.toBe(b.id);}finally{a.close();b.close();}
 });
});
