import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
export function source(){
 const db=new DatabaseSync(':memory:')
 for(const name of fs.readdirSync('cloudflare/migrations').sort()) db.exec(fs.readFileSync('cloudflare/migrations/'+name,'utf8'))
 return db
}
