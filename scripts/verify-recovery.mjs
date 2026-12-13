// Snapshot a disposable developer stack. Restore into fresh named volumes, never the source.
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const [source,image,port,subnet] = process.argv.slice(2)
assert.match(source,/^mi-codex-[a-z0-9-]+$/)
assert.match(image,/^mi-codex:[\w.-]+$/)
assert.match(port,/^45\d{3}$/)
assert.match(subnet,/^10\.\d{1,3}\.\d{1,3}\.0\/28$/)
const random = (n=32)=>randomBytes(n).toString('hex')
const project = 'mi-codex-restore-' + random(4)
const dir = mkdtempSync(join(tmpdir(),'mi-recovery-test-'))
const key = join(dir,'test-only')
const enc = join(dir,'test.dump.enc')
const base = Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^MI_|^COMPOSE_/i.test(k)))
const env = {...base,MI_COMPOSE_API_PORT:port,MI_COMPOSE_DEV_LOGIN:'1',MI_DB_PASSWORD:random(),MI_REST_PASSWORD:random(),MI_JOBS_PASSWORD:random(),MI_JWT_SECRET:random()}
function run(cmd,args,input,options={}) {
  const r = spawnSync(cmd,args,{env,input,timeout:120000,maxBuffer:128<<20})
  if (r.status!==0) throw Error(cmd+' '+args[0]+' failed '+(r.error?.message || r.status)+' '+String(r.stderr).split('\n').filter(s=>/error|failed/i.test(s)).at(-1)?.replace(/[0-9a-f]{32,}/gi,'[redacted]').slice(0,150))
  return r.stdout
}
const docker=(...args)=>run('docker',args).toString().trim()
const compose=(...args)=>docker('compose','-f','compose.yaml','-f',join(dir,'net.yaml'),'-p',project,...args)
const sql=(id,text)=>run('docker',['exec','-i',id+'-db-1','psql','-U','mi_admin','-d','mi_toolbox','-XAtq','-v','ON_ERROR_STOP=1'],text).toString().trim()
const sha=b=>createHash('sha256').update(b).digest('hex')
const sourceDb=source+'-db-1'
assert.equal(sql(source,"select bool_and(owner_id in ('mi-local-a','mi-local-b')) from households"),'t')
assert.equal(sql(source,'select count(*) from mi_stage.wechat_identity'),'0')
const dump = run('docker',['exec',sourceDb,'pg_dump','-Fc','-U','mi_admin','-d','mi_toolbox'])
assert.equal(dump.subarray(0,5).toString(),'PGDMP')
writeFileSync(key,random(),{mode:0o600,flag:'wx'})
const crypto=(args,bytes)=>run(process.execPath,['scripts/family-test-crypto.mjs',...args],bytes)
crypto(['encrypt',key,random(12),enc],dump)
const plain = crypto(['decrypt',key,enc,'--stdout',sha(dump)])
assert.deepEqual(sha(plain),sha(dump))
console.log('PASS pg_dump and AES-GCM round trip',dump.length,sha(readFileSync(enc)))
writeFileSync(join(dir,'net.yaml'), JSON.stringify({networks:{default:{ipam:{config:[{subnet}]}}}}))
docker('tag',image,project+'-local-api:latest')
console.log('Recovery target',project,port)
compose('up','-d','--no-build','--wait','db')
const vol=id=>docker('inspect','-f','{{range .Mounts}}{{.Name}}{{end}}',id+'-db-1')
assert.notEqual(vol(project),vol(source))
sql(project,`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE ROLE mi_local_rest LOGIN NOINHERIT; GRANT authenticated,anon TO mi_local_rest;
CREATE ROLE mi_local_job LOGIN NOINHERIT; CREATE ROLE mi_local_wechat LOGIN NOINHERIT;`)
run('docker',['exec','-i',project+'-db-1','pg_restore','--exit-on-error','--single-transaction','-U','mi_admin','-d','mi_toolbox'],plain)
const tables = 'households members locations items batches records allergies drug_allergy_links medication_plans medication_doses medication_plan_requests stock_intake_requests mi_stage.wechat_identity mi_local.item_photos mi_local.revoked_sessions mi_local.initialized'.split(' ')
for(const t of tables){
  const q='COPY (SELECT to_jsonb(t) FROM '+t+' t ORDER BY 1) TO STDOUT;'
  assert.equal(sha(sql(project,q)),sha(sql(source,q)),t)
}
console.log('PASS 16 exact table comparisons including stored photos, migration versions and identity')
const verify = () => console.log(run(process.execPath,['scripts/verify-family-boundaries.mjs',port,'read']).toString().trim())
compose('up','-d','--no-build','--wait')
verify()
for(const services of [['api'],['db'],['db','rest','api']]){
  compose('restart',...services)
  let ready=false
  for(let n=0;n<45;n++){
    await new Promise(r=>setTimeout(r,1000))
    ready=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(3000)}).then(r=>r.ok,()=>false)
    if(ready)break
  }
  assert.ok(ready)
  verify()
  console.log('PASS restart and API readback',services.join(','))
}
console.log('PASS recovery',project,'volume',vol(project))
