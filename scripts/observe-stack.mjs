// No login credentials or household data are written to the journal.
import {execFileSync,spawnSync} from 'node:child_process'
import {appendFileSync, statfsSync, readFileSync, statSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const [project,port,out,seconds='60',step='15',stateDir] = process.argv.slice(2)
assert.match(project||'',/^mi-[a-z0-9-]{1,50}$/)
assert.match(port||'',/^\d{4,5}$/)
assert.ok(out && /^\d+$/.test(seconds) && /^\d+$/.test(step) && +step>=5 && +step<=300)
const docker = (...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:12000}).trim()
const containers = ['db','rest','api'].map(s=>project+'-'+s+'-1')
const base='http://127.0.0.1:'+port
assert.equal(docker('port',containers[2],'3000/tcp'),'127.0.0.1:'+port)
for(const ctr of containers)assert.equal(docker('inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',ctr),project)
const start=Date.now(), end=start+1000*Number(seconds)
const record=entry=>{const line=JSON.stringify({at:new Date(),project,...entry});appendFileSync(out,line+'\n',{mode:0o600});console.log(line)}
const metrics={samples:0,failed:0,requests:0,bad:0,http502:0,http503:0}
const local=project.startsWith('mi-codex-')
const rehearsal=/^mi-(codex|rehearsal|recovered)-/.test(project)
const logSize=(name,from,to)=>{
  const r=spawnSync('docker',['logs','--since',new Date(from).toISOString(),'--until',new Date(to).toISOString(),name],{maxBuffer:12<<20,timeout:10000})
  if(r.error?.code==='ENOBUFS')return 12<<20
  if(r.status!==0)throw Error('logs unavailable')
  return r.stdout.length+r.stderr.length
}
const http=async(path,init={})=>{
  const res=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(4000),...init}).catch(()=>null)
  metrics.requests++
  if(!res?.ok)metrics.bad++
  if(res?.status===502)metrics.http502++
  if(res?.status===503)metrics.http503++
  return res
}
let session,baseline,previous,previousTime=start,interrupted=false
record({event:'start',requestedSeconds:+seconds,step:+step,local})
do {
  const t=Date.now()
  const sample={event:'sample',issues:[]}
  metrics.samples++
  try {
    const health=await Promise.all(Array.from({length:local?4:1},()=>http('/health')))
    sample.health=health.map(x=>x?.status || 0)
    sample.latencyMs=Date.now()-t
    for(const r of health)if(!r?.ok || !(await r.json()).ready) sample.issues.push('health')
    if(local) {
      if(!session || session.expiresAt<Date.now()+5000)session=await (await http('/auth/development',{method:'POST',headers:{'content-type':'application/json'},body:'{"account":"a"}'})).json()
      assert.equal(session?.user?.id,'mi-local-a')
      const r=await http('/data/items?select=id&order=id.asc&limit=1',{headers:{authorization:'Bearer '+session.accessToken}})
      sample.session=r.ok
      const current=createHash('sha256').update(await r.text()).digest('hex')
      if(!baseline)baseline=current
      if(!r.ok || current!==baseline)sample.issues.push('session/persistence')
    }
    const db=docker('exec',containers[0],'psql','-XAtq','-U','mi_admin','-d','mi_toolbox','-c',
      "SELECT json_build_object('connections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()),'items',(SELECT count(*) FROM public.items),'late',EXISTS(SELECT FROM medication_doses d JOIN medication_plans p ON d.plan_id=p.id WHERE d.status='pending' AND d.scheduled_at+(p.miss_threshold_minutes+6)*interval '1 min'<now()),'size',pg_database_size(current_database()))")
    sample.database=JSON.parse(db)
    if(sample.database.late)sample.issues.push('missed-dose-backlog')
    const states=docker('inspect','-f','{{.State.Running}} {{.RestartCount}}',...containers).split(/\r?\n/)
    sample.restarts=states.map(s=>Number(s.split(' ')[1]))
    if(states.some(s=>!s.startsWith('true '))||previous&&sample.restarts.some((n,i)=>n!==previous[i]))sample.issues.push('container')
    previous=sample.restarts
    sample.resource=docker('stats','--no-stream','--format','{{.CPUPerc}} {{.MemUsage}}',...containers).split(/\r?\n/)
    const disk=statfsSync('.')
    sample.freeGiB=+(disk.bavail*disk.bsize/2**30).toFixed(2)
    if(sample.freeGiB<2)sample.issues.push('disk')
    sample.logBytes=containers.map(c=>logSize(c,previousTime,t))
    if(!local){
      sample.session='requires device verification'
      const auth=await fetch(base+'/data/items?limit=1',{redirect:'error',signal:AbortSignal.timeout(4000)})
      sample.unauthenticated=auth.status
      await auth.body.cancel()
      if(auth.status!==401)sample.issues.push('auth-boundary')
    }
    if(sample.logBytes.some(n=>n>10485760))sample.issues.push('log-growth')
    if(stateDir) {
      const last=readFileSync(join(stateDir,'backup-encrypted-latest.txt'),'utf8').trim()
      sample.backupAgeHours=+((Date.now()-statSync(join(last,'db.dump.enc')).mtimeMs)/3600000).toFixed(2)
      if(sample.backupAgeHours>26 || !readFileSync(join(last,'manifest.txt'),'utf8').includes('integrity=PASS'))sample.issues.push('backup')
    } else sample.backup='not configured'
  } catch { sample.issues.push('collection-failed') }
  if(t-previousTime>Number(step)*2000+15000){interrupted=true;sample.issues.push('gap')}
  previousTime=t
  if(sample.issues.length)metrics.failed++
  record(sample)
  if(t>=end)break
  await wait(Math.max(0,Math.min(end,t+Number(step)*1000)-Date.now()))
}while(true)
record({event:'end',...metrics,elapsedSeconds:(Date.now()-start)/1000,failureRate:metrics.bad/metrics.requests,interrupted,
  observation72h:rehearsal || !stateDir || +seconds<259200 ? 'NOT_ELIGIBLE' : metrics.failed||metrics.bad||interrupted ? 'FAILED':'REVIEW_REQUIRED'})
if(metrics.bad||metrics.failed)process.exitCode=1
