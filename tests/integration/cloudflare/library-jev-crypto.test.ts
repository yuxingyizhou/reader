import {it,expect} from 'vitest';
import {encryptJevKey,decryptJevKey,encryptionReady} from '../../../src/server/cloudflare/library/jev/jev-crypto';
it('encrypts owner-bound secrets and retains derived-mode decryption after adding dedicated key',async()=>{
 const env={AUTH_SECRET:crypto.randomUUID()+crypto.randomUUID(),APP_ORIGIN:'https://example.test'};const value=crypto.randomUUID(),encrypted=await encryptJevKey(env,'owner',value);
 expect(encrypted).not.toContain(value);expect(await decryptJevKey({...env,JEV_CREDENTIAL_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))},'owner',encrypted)).toBe(value);
 await expect(decryptJevKey(env,'other',encrypted)).rejects.toThrow();expect(encryptionReady({...env,AUTH_SECRET:'short'})).toBe(false);
});
it('uses dedicated mode when supplied and rejects tampered envelopes and secret rotation',async()=>{
 const env={AUTH_SECRET:crypto.randomUUID()+crypto.randomUUID(),APP_ORIGIN:'https://example.test',JEV_CREDENTIAL_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))};const value=crypto.randomUUID(),cipher=await encryptJevKey(env,'owner',value);expect(JSON.parse(cipher).mode).toBe('dedicated');expect(await decryptJevKey(env,'owner',cipher)).toBe(value);await expect(decryptJevKey({...env,JEV_CREDENTIAL_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))},'owner',cipher)).rejects.toThrow('JEV_ENCRYPTION_UNAVAILABLE');const tampered=JSON.parse(cipher);tampered.cipher='AAAA';await expect(decryptJevKey(env,'owner',JSON.stringify(tampered))).rejects.toThrow('JEV_ENCRYPTION_UNAVAILABLE');
});
it('refuses an explicitly configured invalid dedicated key instead of silently changing modes',async()=>{const env={AUTH_SECRET:crypto.randomUUID(),APP_ORIGIN:'https://example.test',JEV_CREDENTIAL_KEY:'invalid'};expect(encryptionReady(env)).toBe(false);await expect(encryptJevKey(env,'owner',crypto.randomUUID())).rejects.toThrow('JEV_ENCRYPTION_UNAVAILABLE');});
