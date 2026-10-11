// Historical Supabase runner. Use cloudflare-load-test.mjs on this branch; run this only from the old main with its dependencies.
import {createClient} from '@supabase/supabase-js';
import {performance} from 'node:perf_hooks';
import {randomUUID} from 'node:crypto';
const url=process.env.LOAD_TEST_SUPABASE_URL,key=process.env.LOAD_TEST_SUPABASE_KEY;
if(!url||!key||process.env.LOAD_TEST_ISOLATED_PROJECT!=='yes'){console.error('仅在独立测试项目运行。设置 LOAD_TEST_SUPABASE_URL、LOAD_TEST_SUPABASE_KEY、LOAD_TEST_ISOLATED_PROJECT=yes。');process.exit(1);}
const duration=Math.max(30,Number(process.env.LOAD_TEST_SECONDS||120)),clients=[],latencies=[],failures=[];
if(!Number.isFinite(duration)||duration>86400)throw new Error('LOAD_TEST_SECONDS must be 30..86400');
const timedFetch=(input,init)=>fetch(input,{...init,signal:AbortSignal.any([...(init?.signal?[init.signal]:[]),AbortSignal.timeout(10000)])});
async function rpc(client,name,args){const start=performance.now();const{data,error}=await client.rpc(name,args);if(name==='reading_command')latencies.push(performance.now()-start);if(error)throw new Error(error.message);return data;}
let room;let channels=[];
try{
 for(let i=0;i<11;i++){const client=createClient(url,key,{global:{fetch:timedFetch},auth:{persistSession:false,autoRefreshToken:true}});const{error}=await client.auth.signInAnonymously();if(error)throw error;clients.push(client);await rpc(client,'bootstrap_profile',{p_nickname:`负载读者${i+1}`});}
 room=await rpc(clients[0],'create_room',{p_name:`十人验证 ${Date.now()}`,p_visibility:'public'});
 const snapshots=await Promise.all(clients.slice(0,10).map(c=>rpc(c,'join_session',{p_room_id:room.id,p_client_id:randomUUID()})));
 const seatNos=snapshots.map(s=>s.visit.seatNo);if(new Set(seatNos).size!==10)throw new Error('duplicate seats');
 const{error:full}=await clients[10].rpc('join_session',{p_room_id:room.id,p_client_id:randomUUID()});if(!full?.message.includes('ROOM_FULL'))throw new Error('eleventh client did not receive ROOM_FULL');
 let realtimeErrors=0,broadcasts=0;
 await Promise.all(clients.slice(0,10).map((c,i)=>new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(new Error('Realtime subscription timeout')),15000);
  const ch=c.channel(`room:${room.id}`,{config:{private:true}}).on('broadcast',{event:'snapshot_changed'},()=>broadcasts++).subscribe(status=>{if(status==='SUBSCRIBED'){clearTimeout(timeout);resolve();}else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){realtimeErrors++;}});channels.push({client:c,channel:ch});
 })));
 const start=Date.now();let rounds=0;
 // Heartbeats without a state change are deliberately quiet. Probe a real,
 // server-authorized event after subscribing instead of expecting heartbeat spam.
 await rpc(clients[0],'page_turn',{p_visit_id:snapshots[0].visit.id,p_epoch:snapshots[0].visit.epoch});
 while(Date.now()-start<duration*1000){await new Promise(r=>setTimeout(r,15000));rounds++;
  await Promise.all(clients.slice(0,10).map(async(c,i)=>{try{const visit=snapshots[i].visit;const args={p_visit_id:visit.id,p_epoch:visit.epoch,p_seq:visit.seq+1,p_action:'heartbeat',p_activity:true};const next=await rpc(c,'reading_command',args);const repeat=await rpc(c,'reading_command',args);if(next.visitSeconds!==repeat.visitSeconds)throw new Error('retry double credited');snapshots[i]=repeat;}catch(e){failures.push({reader:i+1,message:e.message});}}));
 }
 const expected=rounds*15;const seconds=snapshots.map(s=>s.visitSeconds);
 for(const value of seconds)if(Math.abs(value-expected)>rounds*3+10)failures.push({message:'unexpected ledger duration',seconds:value,expected});
 latencies.sort((a,b)=>a-b);const p95=Math.round(latencies[Math.floor(latencies.length*.95)]||0);if(!broadcasts)failures.push({message:'no realtime broadcast received'});if(p95>=1000)failures.push({message:'command P95 exceeds 1000ms target',p95});
 const report={readers:10,requestedSeconds:duration,elapsedSeconds:Math.round((Date.now()-start)/1000),rounds,uniqueSeats:new Set(seatNos).size,eleventh:'ROOM_FULL',rpcP95Ms:p95,broadcasts,realtimeErrors,ledgerSeconds:seconds,failures};console.log(JSON.stringify(report,null,2));if(failures.length||realtimeErrors)process.exitCode=1;
} catch(e){console.error(e.message);process.exitCode=1;}
finally{
 await Promise.allSettled(clients.slice(0,10).map(async c=>{if(!room)return;const snap=await rpc(c,'room_snapshot',{p_room_id:room.id});if(snap.visit)await rpc(c,'reading_command',{p_visit_id:snap.visit.id,p_epoch:snap.visit.epoch,p_seq:snap.visit.seq+1,p_action:'leave'});}));
 await Promise.allSettled(channels.map(({client,channel})=>client.removeChannel(channel)));
 await Promise.allSettled(clients.map(c=>c.auth.signOut()));
}
