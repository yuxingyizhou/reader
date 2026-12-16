import {clientId as newClientId} from './client-id';
type Storage=Pick<globalThis.Storage,'getItem'|'setItem'>;
/** sessionStorage survives refresh but can be copied. Live documents arbitrate it. */
export async function claimTabIdentity(storage:Storage,createChannel=()=>new BroadcastChannel('reading-tab-identity')){
 let id=storage.getItem('reading-client-id')||newClientId();const instance=newClientId();
 const channel=createChannel();let claimed=false;
 channel.onmessage=({data})=>{
  if(!data||data.instance===instance||data.id!==id)return;
  if(data.kind==='ping')channel.postMessage({kind:'pong',id,instance});
  if(!claimed){id=newClientId();storage.setItem('reading-client-id',id);}
 };
 channel.postMessage({kind:'ping',id,instance});
 await new Promise(r=>setTimeout(r,100));claimed=true;storage.setItem('reading-client-id',id);
 return {id,close:()=>channel.close()};
}
