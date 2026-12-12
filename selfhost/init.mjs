import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
writeFileSync(new URL('.env',import.meta.url),['DB_PASSWORD','AUTH_SECRET'].map(k=>k+'='+randomBytes(32).toString('hex')).join('\n')+'\n',{flag:'wx',mode:0o600})
