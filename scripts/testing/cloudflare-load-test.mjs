import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {sessionCookie} from './session-cookie.mjs';
if(process.env.LOAD_TEST_ISOLATED_PROJECT!=='yes')throw Error('Set LOAD_TEST_ISOLATED_PROJECT=yes only for a separate test Worker/D1.');
const base=new URL(process.env.BASE_URL||'http://localhost:3121').origin,seconds=Number(process.env.LOAD_TEST_SECONDS||120);if(!Number.isFinite(seconds)||seconds<15||seconds>7200)throw Error('Duration must be 15–7200 seconds.');
const latencies=[],clients=[],room='00000000-0000-4000-8000-000000000001';
async function call(client,path,input){const start=performance.now();const r=await fetch(base+path,{method:input===undefined?'GET':'POST',headers:{origin:base,cookie:client.cookie,'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input),signal:AbortSignal.timeout(30000)});latencies.push(performance.now()-start);const cookie=sessionCookie(r.headers);if(cookie)client.cookie=cookie;const data=await r.json();if(!r.ok)throw Error(data.error?.code||`HTTP_${r.status}`);return data;}
const rpc=async(c,method,args={})=>(await call(c,'/api/rpc',{method,args})).data;
for(let i=0;i<10;i++){const c={cookie:'',visit:null,seq:0};await call(c,'/api/auth/sign-in/anonymous',{});await rpc(c,'bootstrap_profile');clients.push(c);}
const book=await rpc(clients[0],'add_book',{p_title:'隔离负载测试 '+Date.now(),p_author:'测试数据'});
for(const [i,c] of clients.entries()){c.visit=(await rpc(c,'join_book_session',{p_room_id:room,p_client_id:`load-${i}`,p_book_id:book.id})).visit;}
let heartbeats=0;const end=Date.now()+seconds*1000;
try{while(Date.now()+15000<=end){await new Promise(r=>setTimeout(r,15000));await Promise.all(clients.map(async c=>{const args={p_visit_id:c.visit.id,p_epoch:c.visit.epoch,p_seq:++c.seq,p_action:'heartbeat',p_activity:true};const ack=await rpc(c,'reading_command',args);const duplicate=await rpc(c,'reading_command',args);assert.deepEqual(duplicate,ack);heartbeats++;}));}}
finally{for(const c of clients){try{await rpc(c,'finish_book_session',{p_visit_id:c.visit.id,p_epoch:c.visit.epoch,p_seq:++c.seq,p_body:'',p_activity:false});}catch{}}}
latencies.sort((a,b)=>a-b);const report={durationSeconds:seconds,readers:10,confirmedHeartbeats:heartbeats,p95Ms:latencies[Math.floor(latencies.length*.95)],requestCount:latencies.length,receiptRetryChecks:heartbeats,d1Metadata:'API does not disclose database metadata. Combine with isolated D1 metadata test and remote dashboard metrics; no remote quota or CPU claim.'};await mkdir('artifacts',{recursive:true});await writeFile('artifacts/cloudflare-load.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
