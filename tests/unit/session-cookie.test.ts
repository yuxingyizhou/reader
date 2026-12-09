import {it,expect} from 'vitest';
it('preserves both HTTPS Secure and local session cookie names',async()=>{
 const {sessionCookie}=await import('../../scripts/testing/session-cookie.mjs');
 const https=new Headers();https.append('set-cookie','__Secure-better-auth.session_token=signed; Secure; HttpOnly; SameSite=Lax; Path=/');https.append('set-cookie','unrelated=value; Path=/');
 expect(sessionCookie(https)).toBe('__Secure-better-auth.session_token=signed');
 const local=new Headers({'set-cookie':'better-auth.session_token=local; HttpOnly; Path=/'});expect(sessionCookie(local)).toBe('better-auth.session_token=local');
});
