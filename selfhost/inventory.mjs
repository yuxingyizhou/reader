import {source} from './schema-source.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=source()
const sql=readFileSync('selfhost/001.sql','utf8')
const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
console.log('# D1 迁移清单\n\n基线 cloudflare-rebuild 0c5be8f，0001 至 0027。共 '+names.length+' 张业务表。下表来自空库结构，不代表已导入生产数据。\n\n| 表 | 主键 | 外键数 | 源触发器数 |\n|---|---|---:|---:|')
for(const {name} of names){
 const columns=db.prepare('PRAGMA table_info('+name+')').all()
 const ddl=sql.split('CREATE TABLE IF NOT EXISTS `'+name+'` (')[1]?.split(') ENGINE')[0]
 assert.ok(ddl,name)
 for(const c of columns)assert.ok(ddl.includes('\n  `'+c.name+'` '),name+'.'+c.name)
 const keys=columns.filter(x=>x.pk).sort((a,b)=>a.pk-b.pk).map(x=>x.name)
 const fk=new Set(db.prepare('pragma foreign_key_list('+name+')').all().map(x=>x.id))
 assert.equal(ddl.match(/FOREIGN KEY/g)?.length??0,fk.size,name)
 const triggers=db.prepare("select count(*) n from sqlite_master where type='trigger' and tbl_name=?").get(name)
 console.log('| '+[name,keys.join(', ')||'无',fk.size,triggers.n].join(' | ')+' |')
}
console.log('\n## 需逐一复核的 SQLite 触发器\n')
for(const {name,tbl_name} of db.prepare("SELECT name,tbl_name FROM sqlite_master WHERE type='trigger' ORDER BY tbl_name,name").all())console.log('- '+tbl_name+' / '+name)
