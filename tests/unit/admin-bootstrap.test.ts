import {expect,it} from 'vitest';
import {bootstrapAdmin} from '../../scripts/cloudflare/bootstrap-admin.mjs';
it('sends secret only in the bootstrap header and exposes no password in the result',async()=>{
 let sent:RequestInit|undefined;
 const result=await bootstrapAdmin('https://test.example',{secret:'private-secret',email:'user@example.com',name:'User',password:'private-password'},async(_url:unknown,init?:RequestInit)=>{sent=init;return Response.json({id:'server-id',email:'user@example.com'});});
 expect(JSON.stringify(result)).not.toContain('private');expect(JSON.parse(String(sent?.body))).not.toHaveProperty('secret');
 await expect(bootstrapAdmin('http://remote.example',{})).rejects.toThrow('USE_HTTPS');
});
