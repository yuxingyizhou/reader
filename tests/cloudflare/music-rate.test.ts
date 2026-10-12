import {expect,it} from 'vitest';
import {createHarness} from './harness';

it('reports the remaining QR cooldown without extending it or calling upstream again',async()=>{
 let upstreamCalls=0;const h=await createHarness({musicEnabled:true,outbound:async()=>{upstreamCalls++;return new Response('unavailable',{status:502});}});
 try{
  const headers={origin:'http://localhost','content-type':'application/json'};
  const bootstrap=await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{...headers,'x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email:'music-rate@example.com',name:'Reader',password:'Music-rate-password-123'})});expect(bootstrap.status).toBe(201);
  const login=await h.fetch('http://localhost/api/auth/sign-in/email',{method:'POST',headers,body:JSON.stringify({email:'music-rate@example.com',password:'Music-rate-password-123'})});expect(login.status).toBe(200);
  const cookie=login.headers.getSetCookie().map(x=>x.split(';')[0]).filter(x=>x.startsWith('better-auth.session_token=')).at(-1)!;
  const qr=()=>h.fetch('http://localhost/api/music/netease/qr',{method:'POST',headers:{...headers,cookie},body:'{}'});
  for(let i=0;i<5;i++)expect((await qr()).status).toBe(502);
  const limited=await qr();expect(limited.status).toBe(429);const data=await limited.json() as any;
  expect(data.error).toMatchObject({code:'RATE_LIMITED',retryable:true});
  expect(data.error.retryAfterSeconds).toBeGreaterThan(0);expect(data.error.retryAfterSeconds).toBeLessThanOrEqual(600);
  expect(limited.headers.get('retry-after')).toBe(String(data.error.retryAfterSeconds));
  const again=await qr(),next=await again.json() as any;expect(again.status).toBe(429);expect(next.error.retryAfterSeconds).toBeLessThanOrEqual(data.error.retryAfterSeconds);expect(upstreamCalls).toBe(5);
 }finally{await h.dispose();}
});
