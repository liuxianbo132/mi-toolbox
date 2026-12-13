// Limited to a previously restored synthetic stack. Always start the dependency again.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
const [project,port]=process.argv.slice(2)
assert.match(project,/^mi-codex-restore-[a-f0-9]{8}$/)
assert.match(port,/^45\d{3}$/)
const docker=(...a)=>execFileSync('docker',a,{encoding:'utf8',timeout:40000}).trim()
const rest=project+'-rest-1'
assert.equal(docker('port',project+'-api-1','3000/tcp'),'127.0.0.1:'+port)
assert.equal(docker('inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',rest),project)
const base='http://127.0.0.1:'+port
const request=(path,opts)=>fetch(base+path,{...opts,redirect:'error',signal:AbortSignal.timeout(12000)})
const login=()=>request('/auth/development',{method:'POST',headers:{'content-type':'application/json'},body:'{"account":"a"}'})
const session=await (await login()).json()
assert.equal(session.user.id,'mi-local-a')
const read=()=>request('/data/items?select=id&order=id.asc',{headers:{authorization:'Bearer '+session.accessToken}})
const initial=await (await read()).text()
assert.ok(JSON.parse(initial).length>0)
let n=0
const t=Date.now()
for(let i=0;i<20;i++){
  await Promise.all(Array.from({length:5},async()=>{const r=await read();assert.equal(r.status,200);assert.equal(await r.text(),initial);n++}))
}
console.log('PASS authenticated reads',n,'concurrency=5 elapsedMs='+ (Date.now()-t))
try{
  docker('stop',rest)
  const health=await request('/health')
  const failed=await read()
  assert.equal(health.status,503)
  assert.equal(failed.status,503)
  assert.equal((await failed.json()).code,'DATABASE_UNAVAILABLE')
  console.log('PASS deliberate PostgREST stop on isolated recovery stack, health=503 data=503')
}finally{docker('start',rest)}
for(let i=0;i<35;i++){
  if((await request('/health')).ok)break
  await wait(1000)
}
assert.equal(await (await read()).text(),initial)
console.log('PASS same session and items after recovery')
let denied=false
for(let i=0;i<31;i++){
  const r=await login()
  await r.body.cancel()
  if(r.status===429){denied=true;break}
  assert.equal(r.status,200)
}
assert.ok(denied)
console.log('PASS login quota HTTP 429')

