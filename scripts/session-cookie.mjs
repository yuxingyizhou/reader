export function sessionCookie(headers){return headers.getSetCookie().filter(value=>/^(?:__Secure-)?better-auth\.session_token=/.test(value)).at(-1)?.split(';')[0]||null;}
