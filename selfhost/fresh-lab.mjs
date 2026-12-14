import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
const sample=readFileSync('selfhost/sample/test.json')
const project='reader-empty-'+randomBytes(6).toString('hex')
process.env.READER_LAB_FIXTURES='1'
const compose=(args,input)=>execFileSync('docker',['compose','-p',project,'-f','selfhost/compose.yaml',...args],{input,stdio:['pipe','inherit','inherit']})
try{
 compose(['up','-d','--wait','api'])
 compose(['exec','-T','api','node','check.js'],sample)
 compose(['restart','api'])
 compose(['up','-d','--wait','api'])
 compose(['exec','-T','api','node','check.js'],sample)
}finally{
 compose(['down'])
}
