import {it,expect} from 'vitest';
import {route} from '../../src/server/cloudflare/router';
import type {Env} from '../../src/server/cloudflare/env';
it('allows embedding only the public library, while preserving other asset restrictions',async()=>{
 const env={ASSETS:{fetch:async()=>new Response('page',{headers:{'x-frame-options':'DENY','content-security-policy':"default-src 'self'; frame-ancestors 'none'"}})}} as unknown as Env;
 const publicPage=await route(new Request('http://localhost/shelf-public?slug=test'),env);
 expect(publicPage.headers.get('x-frame-options')).toBeNull();expect(publicPage.headers.get('content-security-policy')).toContain('frame-ancestors *');
 expect((await route(new Request('http://localhost/read'),env)).headers.get('x-frame-options')).toBe('DENY');
});
