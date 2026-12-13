import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
const name='reader-soak-'+randomBytes(5).toString('hex')
const dir='selfhost/sample/'+name
const duration=Number(process.argv[2]||1440)
if(!Number.isInteger(duration)||duration<1||duration>1440)throw Error('Invalid duration')
mkdirSync(dir)
console.log(name)
const env={...process.env,SOAK_NAME:name,DURATION_MINUTES:String(duration)}
function compose(target,args,input){
 const command=['compose','-f','selfhost/compose.yaml']
 if(target)command.push('-p',name,'-f','selfhost/soak.yaml')
 return execFileSync('docker',[...command,...args],{env,input,maxBuffer:64*1024*1024})
}
const isolated=(args,input)=>compose(true,args,input)
const source=args=>compose(false,args)
const db=['exec','-T','db','sh','-c']
const mysql='MYSQL_PWD=$MYSQL_PASSWORD mysql -ureader reader'
const dump=source([...db,'MYSQL_PWD=$MYSQL_PASSWORD mysqldump --single-transaction --no-tablespaces --skip-lock-tables --no-create-db --skip-add-drop-table -ureader reader'])
const archive=source(['exec','-T','api','tar','-C','/data','-cf','-','.'])
isolated(['up','-d','--wait','db'])
isolated([...db,mysql],dump)
// Synthetic URLs only in the disposable copy. No traffic to live subscriptions.
isolated([...db,mysql],Buffer.from(`UPDATE library_rss_feishu SET enabled=0;
 UPDATE library_content_items SET source_url=CONCAT('https://reader-feed.example.org/copy/',id) WHERE kind='newsletter';`))
isolated(['run','--rm','--no-deps','-T','api','tar','-C','/data','-xf','-'],archive)
isolated(['run','--rm','--no-deps','-T','api','node','--input-type=module','-'],readFileSync('selfhost/manifest.mjs'))
isolated(['up','-d','--wait','web'])
isolated(['up','-d','--no-deps','probe'])
writeFileSync(dir+'/containers.txt',isolated(['ps','-aq']))
console.log('Report',dir+'/status.json')
