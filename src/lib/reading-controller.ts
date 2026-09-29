import type { Snapshot, ReadingAction } from './types';
export type ReadingTransport = {command:(id:string,epoch:string,seq:number,action:ReadingAction,seat?:number,activity?:boolean,note?:string)=>Promise<Snapshot>};
type Pending = {id:string;epoch:string;seq:number;action:ReadingAction;seat?:number;activity:boolean;note?:string};
export type ReadingValue = {snapshot:Snapshot|null;connection:'connected'|'offline';error:string|null;receivedAt:number};
export class ReadingController {
 value:ReadingValue;
 private queue:Promise<void>=Promise.resolve();
 private pending:Pending|null=null;
 private listeners=new Set<(value:ReadingValue)=>void>();
 private disposed=false;
 private queued=0;
 private heartbeat:Promise<void>|null=null;
 constructor(private transport:ReadingTransport, initial:Snapshot){this.value={snapshot:initial,connection:'connected',error:null,receivedAt:Date.now()};}
 subscribe(listener:(v:ReadingValue)=>void){this.listeners.add(listener);listener(this.value);return()=>{this.listeners.delete(listener);};}
 private publish(value:ReadingValue){if(this.disposed)return;this.value=value;for(const listener of this.listeners)listener(value);}
 private serial(work:()=>Promise<void>){if(this.queued>=16)return Promise.reject(new Error('QUEUE_FULL'));this.queued++;const result=this.queue.then(work).finally(()=>{this.queued--;});this.queue=result.catch(()=>{});return result;}
 send(action:ReadingAction,seat?:number,activity=false,note?:string):Promise<void>{if(action==='heartbeat'&&this.heartbeat)return this.heartbeat;const result=this.serial(async()=>{
  if(this.disposed)return;
  const retryAction=this.pending?.action;if(this.pending?.action==='leave'&&action==='leave'&&this.pending.note!==note)throw new Error('SEQ_CONFLICT');if(this.pending)await this.transmit();
  if(action==='leave'&&retryAction==='leave'&&!this.value.snapshot?.visit)return;
  const visit=this.value.snapshot?.visit;if(!visit)throw new Error('VISIT_ENDED');
  this.pending={id:visit.id,epoch:visit.epoch,seq:visit.seq+1,action,seat,activity,note};await this.transmit();
 });if(action==='heartbeat'){this.heartbeat=result;void result.then(()=>{this.heartbeat=null;},()=>{this.heartbeat=null;});}return result;}
 retry(){return this.serial(async()=>{if(!this.disposed&&this.pending)await this.transmit();});}
 private async transmit(){const pending=this.pending;if(!pending)return;
  try{const snap=await this.transport.command(pending.id,pending.epoch,pending.seq,pending.action,pending.seat,pending.activity,pending.note);
   if(this.disposed)return;this.pending=null;this.resync(snap);
  }catch(cause){if(this.disposed)return;const message=cause instanceof Error?cause.message:String(cause);
   const domain=/UNAUTHENTICATED|FORBIDDEN|ROOM_FULL|INVITE_INVALID|ACTIVE_VISIT_EXISTS|STALE_EPOCH|VISIT_ENDED|RATE_LIMITED|INVALID_INPUT|SEAT_TAKEN|INVALID_SEAT|INVALID_ACTION|INVALID_REQUEST|INVALID_ROOM_NAME|INVALID_VISIBILITY|INVALID_NICKNAME|INVALID_AVATAR|ROOM_LIMIT|PROFILE_REQUIRED|ROOM_NOT_FOUND|SEQ_CONFLICT|SEQ_GAP|STALE_SEQ|NOTE_REQUIRED|NOTE_TOO_LONG/.test(message);
   if(domain)this.pending=null;
   const revoked=/UNAUTHENTICATED|FORBIDDEN|INVITE_INVALID/.test(message),ended=revoked||/STALE_EPOCH|VISIT_ENDED/.test(message);
   this.publish({...this.value,snapshot:ended&&this.value.snapshot?{...this.value.snapshot,visit:null}:this.value.snapshot,connection:domain&&!revoked?'connected':'offline',error:message});throw cause;
  }
 }
 resync(snapshot:Snapshot){const previous=this.value.snapshot?.visit;if(snapshot.visit&&(!previous||snapshot.visit.id!==previous.id||snapshot.visit.epoch!==previous.epoch)){this.publish({...this.value,snapshot:{...snapshot,visit:null},error:'STALE_EPOCH'});return;}if(previous&&snapshot.visit?.id===previous.id&&snapshot.visit.seq<previous.seq)return;this.publish({snapshot,connection:'connected',error:null,receivedAt:Date.now()});}
 setConnection(connection:ReadingValue['connection']){this.publish({...this.value,connection});}
 dispose(){this.disposed=true;this.listeners.clear();}
}
export function readingIntent(hidden:boolean,blurMs:number):'rest'|'reading'{return hidden||blurMs>=15000?'rest':'reading';}
