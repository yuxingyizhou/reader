import {it,expect} from 'vitest';
import {createHarness} from './harness';
it.skipIf(process.env.RSS_LIVE_TEST!=='1')('reads the real OpenAI RSS through Worker and Durable Object without production accounts',async()=>{
 const h=await createHarness();try{
  const headers={origin:'http://localhost','content-type':'application/json'},input={email:'rss-live@example.test',name:'RSS Live',password:'RSS-live-isolated-password-123'};
  expect((await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{...headers,'x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify(input)})).status).toBe(201);
  const login=await h.fetch('http://localhost/api/auth/sign-in/email',{method:'POST',headers,body:JSON.stringify(input)});const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('better-auth.session_token='))!;
  const response=await h.fetch('http://localhost/api/library/rss',{method:'POST',headers:{...headers,cookie},body:JSON.stringify({url:'https://openai.com/news/rss.xml'})});
  expect(response.status,await response.clone().text()).toBe(200);const data=await response.json() as any;expect(data.title).toBe('OpenAI News');expect(data.items.length).toBeGreaterThan(0);expect(data.items.length).toBeLessThanOrEqual(50);expect(data.items.every((a:any)=>a.url.startsWith('https://openai.com/'))).toBe(true);console.log('Real OpenAI RSS:',data.title,data.items.length,'articles');
 }finally{await h.dispose();}
},60000);
