// Only for synthetic fixtures. Target is a fresh, isolated Compose project.
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
const project='reader-restore-'+randomBytes(5).toString('hex')
const compose=(args,input)=>execFileSync('docker',['compose','-f','selfhost/compose.yaml',...args],{input,maxBuffer:32*1024*1024})
const target=(args,input)=>compose(['-p',project,...args],input)
const db=['exec','-T','db','sh','-c']
const mysql='MYSQL_PWD=$MYSQL_PASSWORD mysql -ureader reader'
const totals=mysql+' -BN -e "SELECT COUNT(*) FROM user;SELECT COUNT(*) FROM reader_uploads;SELECT COUNT(*) FROM book_covers;SELECT COUNT(*) FROM reader_progress;SELECT COUNT(*) FROM reader_annotations;SELECT COUNT(*) FROM reader_bookmarks;"'
console.log('Restore project',project)
compose(['stop','web','api'])
try{
 const dump=compose([...db,'MYSQL_PWD=$MYSQL_PASSWORD mysqldump --single-transaction --no-tablespaces --skip-lock-tables --no-create-db --skip-add-drop-table -ureader reader'])
 const archive=compose(['run','--rm','--no-deps','-T','api','tar','-C','/data','-cf','-','.'])
 target(['up','-d','--wait','db'])
 target([...db,mysql],dump)
 target(['run','--rm','--no-deps','-T','api','tar','-C','/data','-xf','-'],archive)
 if(!target([...db,totals]).equals(compose([...db,totals])))throw Error('Counts differ')
 target(['up','-d','--wait'])
 execFileSync(process.execPath,['selfhost/smoke.mjs','--read-only'],{stdio:'inherit'})
 execFileSync(process.execPath,['selfhost/browser.mjs'],{stdio:'inherit'})
 console.log('Restore OK')
}finally{
 target(['down'])
 compose(['up','-d','--wait'])
}
