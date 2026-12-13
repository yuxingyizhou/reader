import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const name=process.argv[2]
assert.match(name,/^reader-soak-[a-f0-9]{10}$/)
const dir='selfhost/sample/'+name
if(process.argv.includes('--wait'))execFileSync('docker',['wait',name+'-probe-1'],{stdio:'ignore'})
const status=JSON.parse(readFileSync(dir+'/status.json'))
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim()
const ids=readFileSync(dir+'/containers.txt','utf8').trim().split(/\s+/)
assert.equal(ids.length,4)
const services=ids.map(id=>{
 assert.match(id,/^[a-f0-9]{12,64}$/)
 const [service,state,restarts,oom,code]=docker('inspect','-f','{{.Name}} {{.State.Status}} {{.RestartCount}} {{.State.OOMKilled}} {{.State.ExitCode}}',id).split(' ')
 assert.ok(service.startsWith('/'+name+'-'))
 return {service,state,restarts:Number(restarts),oom:oom==='true',code:Number(code)}
})
const cards=docker('logs',name+'-api-1').split('\n').filter(l=>l.startsWith('LOCAL_DIGEST_RECEIVED')).length
const ok=services.every(s=>!s.oom&&!s.restarts&&!s.code&&s.state===(status.finished&&s.service.endsWith('-probe-1')?'exited':'running'))
const verdict=status.finished?(status.passed&&ok&&cards===1?'passed':'failed'):(ok&&Date.now()-Date.parse(status.updated)<100000&&!status.failed?'running':'check')
const result={name,verdict,services,cards,status}
console.log(result)
writeFileSync(dir+'/report.json',JSON.stringify(result,null,2))
if(['check','failed'].includes(verdict))process.exitCode=1
