import {afterEach,it,expect,vi} from 'vitest';
import {createReaderSyncController} from '../../../src/lib/reader/sync-controller';
import {emptyReaderState,readerStateStore} from '../../../src/lib/reader/state-store';
import type {LocalReaderState} from '../../../src/lib/reader/state-store';
import type {ReaderOperation,ReaderStatePage} from '../../../src/lib/reader/state-types';
import {ApiError} from '../../../src/lib/auth-client';
const scope={userId:'alice',bookId:'book',hash:'a'.repeat(64)},point=(progress=.2)=>({cfi:`epubcfi(/6/2!/4/2/1:${Math.round(progress*10)})`,sectionHref:'a.xhtml',sectionLabel:'第一章',progress});
const cloud=():ReaderStatePage=>({scope,stateVersion:0,progress:{value:null,revision:0,updatedAt:0,deviceId:null},annotations:[],bookmarks:[],nextCursor:null});
function setup(remote=cloud(),extra={}){
 let data:LocalReaderState=emptyReaderState(),epoch=1,listener=()=>{};const snapshots:any[]=[];
 const store={...readerStateStore,read:async()=>structuredClone(data),stage:async(_:unknown,operation:ReaderOperation)=>{const seq=++data.seq;data.pending.push({seq,operation,sent:false});if(operation.kind==='progress')data.progress.value=operation.value;return seq;},claim:async(_:unknown,seq:number)=>{const p=data.pending.find(p=>p.seq===seq);if(p)p.sent=true;return p||null;},markImported:async()=>{data.imported=true;},applyRemote:async(_:unknown,page:any)=>{if(!data.pending.some(p=>p.operation.kind==='progress'))data.progress=page.progress;data.stateVersion=page.stateVersion;data.imported=true;},ack:async(_:unknown,seq:number,result:any)=>{const p=data.pending.find(p=>p.seq===seq);if(!p)return;if(result.status==='applied'){data.pending=data.pending.filter(p=>p.seq!==seq);if(p.operation.kind==='progress')data.progress=result.record;}else data.conflicts.push(result);},discard:async(_:unknown,opId:string)=>{data.pending=data.pending.filter(p=>p.operation.opId!==opId);data.conflicts=data.conflicts.filter(c=>c.opId!==opId);}};
 const api={state:vi.fn(async()=>structuredClone(remote)),recent:vi.fn(),sync:vi.fn(async(_:unknown,ops:ReaderOperation[])=>({stateVersion:++remote.stateVersion,results:ops.map(op=>({opId:op.opId,status:'applied' as const,record:op.kind==='progress'?{value:op.value,revision:op.baseRevision+1,updatedAt:Date.now(),deviceId:op.deviceId}:{id:op.id,value:op.value,revision:op.baseRevision+1,createdAt:Date.now(),updatedAt:Date.now(),deleted:op.value===null}}))}))};
 const controller=createReaderSyncController({scope,registered:true,store,api:api as never,identity:{currentEpoch:()=>epoch,subscribe:cb=>{listener=cb;return()=>{};}},onChange:s=>snapshots.push(s),...extra});
 return {controller,api,snapshots,get data(){return data;},remote,invalidate(){epoch++;listener();}};
}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('never uploads restore/reflow events and throttles ordinary progress to five seconds',async()=>{
 vi.useFakeTimers();vi.setSystemTime(100000);const x=setup();await x.controller.open();await x.controller.recordPosition(point(),'restore');await x.controller.recordPosition(point(),'reflow');await vi.advanceTimersByTimeAsync(10);expect(x.api.sync).not.toHaveBeenCalled();
 await x.controller.recordPosition(point(.7),'user');await vi.advanceTimersByTimeAsync(1);expect(x.api.sync).toHaveBeenCalledTimes(1);
 await x.controller.recordPosition(point(.3),'user');await vi.advanceTimersByTimeAsync(4998);expect(x.api.sync).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(2);expect(x.api.sync).toHaveBeenCalledTimes(2);expect(x.api.sync.mock.calls[1][1][0].value).toMatchObject({progress:.3});x.controller.dispose();
});
it('opens in 800ms and offers late remote progress rather than jumping',async()=>{
 vi.useFakeTimers();const x=setup();let resolve!:(v:ReaderStatePage)=>void;x.api.state.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));const opening=x.controller.open();await vi.advanceTimersByTimeAsync(800);expect((await opening).initial).toBeNull();expect(x.snapshots.at(-1).status).toBe('pending');await x.controller.recordPosition(point(.1),'restore');
 const remote=cloud();remote.progress={value:point(.8),revision:3,updatedAt:1000,deviceId:'other'};remote.stateVersion=3;resolve(remote);await vi.advanceTimersByTimeAsync(1);expect(x.snapshots.at(-1).resume).toEqual(point(.8));expect(x.api.sync).not.toHaveBeenCalled();x.controller.dispose();
});
it('polls only while visible and cancels work on identity changes',async()=>{
 vi.useFakeTimers();const x=setup();await x.controller.open();const initial=x.api.state.mock.calls.length;x.controller.setVisible(false);await vi.advanceTimersByTimeAsync(90000);expect(x.api.state).toHaveBeenCalledTimes(initial);x.controller.setVisible(true);await vi.advanceTimersByTimeAsync(1);expect(x.api.state.mock.calls.length).toBeGreaterThan(initial);x.invalidate();const count=x.api.state.mock.calls.length;await vi.advanceTimersByTimeAsync(90000);expect(x.api.state).toHaveBeenCalledTimes(count);expect(vi.getTimerCount()).toBe(0);
});
it('keeps a failed request queued and retries the exact operation after reconnect',async()=>{
 vi.useFakeTimers();const x=setup();await x.controller.open();x.api.sync.mockRejectedValueOnce(new TypeError('offline'));await x.controller.recordPosition(point(),'user');await vi.advanceTimersByTimeAsync(1);expect(x.data.pending).toHaveLength(1);const op=x.api.sync.mock.calls[0][1][0];await x.controller.retry();expect(x.api.sync.mock.calls[1][1][0]).toEqual(op);expect(x.data.pending).toHaveLength(0);x.controller.dispose();
});
it('does not clear or publish private state after an in-flight request changes account',async()=>{
 vi.useFakeTimers();const x=setup();let resolve!:(v:ReaderStatePage)=>void;x.api.state.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));const opening=x.controller.open();await vi.advanceTimersByTimeAsync(800);await opening;x.invalidate();const before=x.snapshots.length;const remote=cloud();remote.progress.value=point(.9);resolve(remote);await vi.advanceTimersByTimeAsync(1);expect(x.snapshots).toHaveLength(before);expect(x.data.progress.value).toBeNull();
});
it('backs off through 2/5/15/30/60 seconds without polling around the retry timer',async()=>{
 vi.useFakeTimers();vi.spyOn(Math,'random').mockReturnValue(.5);const x=setup();x.api.state.mockRejectedValue(new TypeError('offline'));await x.controller.open();let count=1;
 for(const delay of [2000,5000,15000,30000,60000]){await vi.advanceTimersByTimeAsync(delay-1);expect(x.api.state).toHaveBeenCalledTimes(count);await vi.advanceTimersByTimeAsync(1);expect(x.api.state).toHaveBeenCalledTimes(++count);}x.controller.dispose();
});
it('requires an explicit choice for progress conflict and rebases that choice to the cloud revision',async()=>{
 vi.useFakeTimers();const x=setup();await x.controller.open();
 x.api.sync.mockImplementationOnce(async(_,ops)=>({stateVersion:9,results:[{opId:ops[0].opId,status:'conflict',current:{value:point(.8),revision:9,updatedAt:900,deviceId:'other'}}]}) as never);
 await x.controller.recordPosition(point(.3),'user');await vi.advanceTimersByTimeAsync(1);expect(x.snapshots.at(-1).resume).toEqual(point(.8));expect(x.data.pending).toHaveLength(1);
 await x.controller.resolve('progress','local');expect(x.api.sync.mock.calls.at(-1)![1][0]).toMatchObject({baseRevision:9,value:{progress:.3}});x.controller.dispose();
});
it('restarts inconsistent pagination and publishes only the complete stable snapshot',async()=>{
 vi.useFakeTimers();const x=setup(),first={...cloud(),stateVersion:1,nextCursor:'next'},last={...cloud(),stateVersion:2};x.api.state.mockResolvedValueOnce(first).mockRejectedValueOnce(new ApiError('READER_STATE_CHANGED',true)).mockResolvedValueOnce(last);await x.controller.open();expect(x.api.state).toHaveBeenCalledTimes(3);expect(x.data.stateVersion).toBe(2);expect(x.snapshots.every(s=>s.state.stateVersion!==1)).toBe(true);x.controller.dispose();
});
it('does not invent progress from a displayed restore when a slow empty cloud response arrives',async()=>{
 vi.useFakeTimers();const x=setup();let finish!:(v:ReaderStatePage)=>void;x.api.state.mockImplementationOnce(()=>new Promise(r=>finish=r));const opening=x.controller.open();await vi.advanceTimersByTimeAsync(800);await opening;await x.controller.recordPosition(point(0),'restore');finish(cloud());await vi.advanceTimersByTimeAsync(5);expect(x.api.sync).not.toHaveBeenCalled();expect(x.data.progress.value).toBeNull();x.controller.dispose();
});
it('does not offer unchanged cloud progress over a throttled local turn',async()=>{
 vi.useFakeTimers();const x=setup();await x.controller.open();await x.controller.recordPosition(point(.2),'user');await vi.advanceTimersByTimeAsync(1);x.remote.progress=structuredClone(x.data.progress);x.remote.stateVersion++;
 await x.controller.recordPosition(point(.6),'user');x.controller.setVisible(true);await vi.advanceTimersByTimeAsync(1);expect(x.snapshots.at(-1).resume).toBeNull();await vi.advanceTimersByTimeAsync(5000);expect(x.snapshots.at(-1).status).toBe('saved');expect(x.snapshots.at(-1).resume).toBeNull();x.controller.dispose();
});
it('does not import a presentation-only point when registered identity is discovered late',async()=>{
 vi.useFakeTimers();const x=setup(cloud(),{initiallyExposed:true,initialPoint:point(0)});await x.controller.open();await vi.advanceTimersByTimeAsync(5);expect(x.api.sync).not.toHaveBeenCalled();expect(x.data.progress.value).toBeNull();x.controller.dispose();
});
it('splits a long offline annotation backlog into valid UTF-8 request bodies',async()=>{
 vi.useFakeTimers();const x=setup();await x.controller.open();for(let i=0;i<10;i++)await x.controller.putAnnotation(crypto.randomUUID(),{...point(),sectionIndex:0,quote:'摘录'.repeat(1900),prefix:'',suffix:'',mark:'highlight',color:'yellow',note:'想法'.repeat(4900)});
 await vi.advanceTimersByTimeAsync(100);expect(x.api.sync.mock.calls.length).toBeGreaterThan(1);for(const call of x.api.sync.mock.calls){const body=JSON.stringify({scope:{bookId:scope.bookId,hash:scope.hash},operations:call[1]});expect(new TextEncoder().encode(body).length).toBeLessThanOrEqual(128*1024);}expect(x.data.pending).toHaveLength(0);x.controller.dispose();
});
