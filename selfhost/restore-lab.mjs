// Local rehearsal data only. Target is a fresh, isolated Compose project.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
const project='reader-restore-'+randomBytes(5).toString('hex')
const compose=(args,input)=>execFileSync('docker',['compose','-f','selfhost/compose.yaml',...args],{input,maxBuffer:32*1024*1024})
const target=(args,input)=>compose(['-p',project,...args],input)
const db=['exec','-T','db','sh','-c']
const mysql='MYSQL_PWD=$MYSQL_PASSWORD mysql -ureader reader'
const inspect=run=>JSON.parse(run(['run','--rm','--no-deps','-T','api','node','--input-type=module','-'],readFileSync('selfhost/manifest.mjs')))
console.log('Restore project',project)
target(['up','-d','--wait','db'])
try{
 compose(['stop','web','api'])
 const source=inspect(compose)
 const dump=compose([...db,'MYSQL_PWD=$MYSQL_PASSWORD mysqldump --single-transaction --no-tablespaces --skip-lock-tables --no-create-db --skip-add-drop-table -ureader reader'])
 const archive=compose(['run','--rm','--no-deps','-T','api','tar','-C','/data','-cf','-','.'])
 target([...db,mysql],dump)
 target(['run','--rm','--no-deps','-T','api','tar','-C','/data','-xf','-'],archive)
 const restored=inspect(target)
 assert.deepEqual(restored,source)
 const {tables,files,unreferenced}=restored
 console.log('Verified',Object.keys(tables).length,'tables,',Object.values(tables).reduce((n,t)=>n+t.count,0),'rows,',Object.keys(files).length,'files,',unreferenced,'unreferenced')
 for(const name of ['rss_feeds','rss_articles','library_rss_feishu_runs','series_chapters','series_progress'])console.log(name,tables[name].count)
 target(['up','-d','--wait'])
 execFileSync(process.execPath,['selfhost/smoke.mjs','--read-only'],{stdio:'inherit'})
 execFileSync(process.execPath,['selfhost/browser.mjs'],{stdio:'inherit'})
 console.log('Restore OK')
}finally{
 try{target(['down'])}finally{compose(['up','-d','--wait'])}
}
