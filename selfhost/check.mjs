import {pool} from './db.mjs'
import {importSample} from './import.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {withCover} from './cover-sample.mjs'
const sample=withCover(JSON.parse(readFileSync(0,'utf8')))
try{
 const first=await importSample(sample)
 const second=await importSample(sample)
 assert.equal(second,0)
 sample.tables.reader_progress[0].revision++
 await assert.rejects(importSample(sample),/Conflicting row: reader_progress/)
 await assert.rejects(importSample({...sample,object:'AA=='}),/Incorrect source file/)
 console.log({first,second,conflict:'rejected',badHash:'rejected'})
}finally{await pool.end()}
