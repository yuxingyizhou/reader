import {randomUUID} from 'node:crypto'
import {isIPv4} from 'node:net'
import {isPublic} from './network.mjs'

export function transport(origin,bind='127.0.0.1',allowPublicHttp=false){
 const url=new URL(origin)
 if(url.origin!==origin)throw Error('APP_ORIGIN must be a canonical origin without a path')
 const host=url.hostname
 const local=host==='localhost'||host==='127.0.0.1'
 if(local&&bind!=='127.0.0.1')throw Error('Set APP_ORIGIN before exposing the web port')
 if(url.protocol==='https:')return 'https'
 if(url.protocol==='http:'&&local)return 'loopback'
 if(url.protocol==='http:'&&isIPv4(host)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))return 'lan-http'
 if(allowPublicHttp&&url.protocol==='http:'&&isIPv4(host)&&isPublic(host))return 'public-http'
 throw Error('HTTP requires a private IPv4 address or localhost. Use HTTPS for public access.')
}

export async function instanceId(pool){
 await pool.query('CREATE TABLE IF NOT EXISTS server_instance(id INT PRIMARY KEY,instance_id CHAR(36) NOT NULL)')
 await pool.execute('INSERT IGNORE INTO server_instance(id,instance_id) VALUES(1,?)',[randomUUID()])
 const [[row]]=await pool.query('SELECT instance_id FROM server_instance WHERE id=1')
 return row.instance_id
}
