// Named allowlist, new output only, no runtime state or old cloud adapter.
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,lstatSync} from 'node:fs'
import {resolve,join,relative,sep,isAbsolute} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const sha=data=>createHash('sha256').update(data).digest('hex')
const target=resolve(process.argv[2]||'.')
const rel=relative('.',target)
assert.ok(!existsSync(target)&&(rel.startsWith('..'+sep)||isAbsolute(rel)))
// 迁移登记表校验：sql/NN-*.sql 必须全部登记在 sql/migrations.json（base/late/excluded），
// 否则拒绝打包，避免“发布了镜像却没有对应迁移”的漂移。
const sqlManifest=JSON.parse(readFileSync('sql/migrations.json','utf8'))
const registeredSql=new Set([...sqlManifest.base,...sqlManifest.late,...Object.keys(sqlManifest.excluded)])
const unregisteredSql=readdirSync('sql').filter(n=>/^\d\d-.*\.sql$/.test(n)&&!registeredSql.has(n.replace(/\.sql$/,'')))
assert.equal(unregisteredSql.length,0,'unregistered sql migrations: '+unregisteredSql.join(','))
const list=['.dockerignore','compose.family-test.yaml','server/Dockerfile','server/package.json','server/package-lock.json','server/tsconfig.json']
for(const [dir,ext] of [['server/src',/\.(ts|mjs)$/],['sql',/^\d\d-.*\.sql$/],['ops',/\.example$/]]){
  list.push(...readdirSync(dir).filter(n=>ext.test(n)).map(n=>dir+'/'+n))
}
for(const name of ['family-test-lib','deploy','healthcheck','backup-encrypted','restore-encrypted','recover-new','update','rollback','ops'])list.push('scripts/'+name+'.sh')
for(const name of ['observe-stack','summarize-proxy','check-origin','family-test-crypto','prepare-identities','prepare-attachments','migrate-workbuddy-csv','restore-probe'])list.push('scripts/'+name+'.mjs')
list.push('sql/migrations.json')
for(const name of ['2026-12-13-restore-hardening'])list.push('sql/drills/'+name+'.sql')
list.push('utils/family-trial-config.js')
for(const name of ['ARCHITECTURE','DEPLOYMENT','OPERATIONS','DATA-MIGRATION','BACKUP-RECOVERY','STABILITY-REPORT','SECURITY-AUDIT'])list.push('docs/'+name+'.md')
mkdirSync(target,{recursive:true})
const hashes=[]
function add(file,content){
  assert.ok(!file.includes('..'))
  const path=join(target,file)
  mkdirSync(resolve(path,'..'),{recursive:true})
  const text=content.replaceAll('\r\n','\n')
  assert.doesNotMatch(text,/wbpk_|BEGIN (?:RSA )?PRIVATE KEY|Bearer eyJ|MI_(?:FT|WECHAT)_\w+=[a-f0-9]{32}/i)
  writeFileSync(path,text,{flag:'wx',mode:file.endsWith('.sh')?0o755:0o644})
  hashes.push(sha(text)+'  '+file+'\n')
}
for(const f of list.sort()){
  assert.ok(lstatSync(f).isFile(),f)
  add(f,readFileSync(f,'utf8'))
}
add('.env.example',[
  '# Reference only. Use a private runtime.env outside the release tree.',
  'MI_FT_PROJECT=mi-family-trial-new','MI_FT_API_PORT=45510','MI_FT_API_IMAGE=mi-codex:rc6',
  'MI_FT_DB_PASSWORD=','MI_FT_REST_PASSWORD=','MI_FT_JOBS_PASSWORD=','MI_FT_JWT_SECRET=',
  'MI_WECHAT_LOGIN_ENABLED=0','MI_WECHAT_AUTO_REGISTER=0','MI_WECHAT_DB_PASSWORD=','MI_WECHAT_APP_ID=','MI_WECHAT_APP_SECRET=',
  'MI_WECHAT_IDENTITY_HMAC_KEY=','MI_WECHAT_TIMEOUT_MS=5000',
  'MI_VISION_PROVIDER=','MI_VISION_API_KEY=','MI_VISION_BASE_URL=','MI_VISION_MODEL=',
  'MI_VISION_OCR_MODEL=','MI_VISION_ALLOWED_MODELS=','MI_VISION_TIMEOUT_MS=25000',
  'MI_VISION_ENABLE_THINKING=0','MI_VISION_DAILY_QUOTA=15',
  'MI_VOICE_API_KEY=','MI_VOICE_HOUSEHOLD_ID=',
  'MI_MED_REMINDER_ENABLED=0','MI_MED_REMINDER_TEMPLATE_ID=','MI_MED_REMINDER_OPENID_KEY=',
  'MI_MED_REMINDER_MINIPROGRAM_STATE=formal','MI_MED_REMINDER_FIELD_MAP=',
  'MI_MED_REMINDER_LEAD_MINUTES=0','MI_MED_REMINDER_TIMEZONE=Asia/Shanghai',
  'MI_MED_REMINDER_WEBHOOK_URL=','MI_MED_REMINDER_WEBHOOK_TYPE=auto',
  'MI_WECOM_CORP_ID=','MI_WECOM_AGENT_ID=','MI_WECOM_SECRET=','MI_WECOM_TO_USER=@all',''].join('\n'))
const version=execFileSync('git',['rev-parse','--short=12','HEAD'],{encoding:'utf8'}).trim()+'-rc6-'+sha(hashes.join('')).slice(0,12)
add('RELEASE',version+'\n')
writeFileSync(join(target,'SHA256SUMS'),hashes.join(''),{flag:'wx'})
for(const s of hashes){
  assert.equal(sha(readFileSync(join(target,s.slice(66).trim()))),s.slice(0,64))
}
// 仅在 Windows 下检测到 GNU tar（如 Git Bash 环境）时将 "D:" 转为 /d/...；Windows 自带 bsdtar 直接使用盘符路径
const isGnuTar = process.platform === 'win32' && /GNU tar/i.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }))
const tarPath = (p) => isGnuTar ? p.replace(/^([A-Za-z]):/, (_m, d) => '/' + d.toLowerCase()).split('\\').join('/') : p.split('\\').join('/')
execFileSync('tar', ['-czf', tarPath(target) + '.tgz', '-C', tarPath(target), '.'])
const checksum=sha(readFileSync(target+'.tgz'))
writeFileSync(target+'.sha256',checksum+'  '+target.split(sep).pop()+'.tgz\n',{flag:'wx'})
console.log({version,files:hashes.length,sha256:checksum})
