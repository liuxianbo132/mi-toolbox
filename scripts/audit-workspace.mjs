// Identify duplicate artifacts, source drift and indicators. Never print matched values.
import {execFileSync} from 'node:child_process'
import {readdirSync,readFileSync,existsSync,writeFileSync} from 'node:fs'
import {resolve,relative,join} from 'node:path'
import {createHash} from 'node:crypto'
const [out,...additional]=process.argv.slice(2)
const git=(...args)=>execFileSync('git',args,{maxBuffer:100<<20,encoding:'utf8'})
const roots=[...new Set([resolve('.'),...git('worktree','list','--porcelain').split('\n').filter(l=>l.startsWith('worktree ')).map(l=>resolve(l.slice(9))),...additional.map(d=>resolve(d))])]
const tests={
 privateKey:/-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/,
 literalSecret:/(?:app[_-]?secret|identity_hmac_key|jwt_secret|db_password|rest_password|jobs_password)\s*['"]?\s*[:=]\s*['"]?[0-9a-f]{32,64}\b/i,
 bearer:/Bearer\s+eyJ[\w-]+\.[\w-]+\.[\w-]{15,}/,
 apiKey:/\b(?:gh[pousr]_[a-zA-Z0-9]{35,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{40,})/,
 dbUrl:/postgres(?:ql)?:\/\/\w+:[a-zA-Z0-9_.-]{14,}@/
}
const files=[],unique=new Set(),findings=[],sources=new Map(),notes=[]
function check(src,label){
  for(const [name,re] of Object.entries(tests)) if(re.test(src)) findings.push({name,label})
}
function walk(dir,index){
 for(const entry of readdirSync(dir,{withFileTypes:true})){
  const name=entry.name, path=join(dir,name), rel=relative(roots[index],path).replaceAll('\\','/')
  if(entry.isSymbolicLink() || /^(?:node_modules|\.git|dist|\.env.*|miniprogram_npm|\.wbapp.*|project.private.config.json|tmp|backups|runtime\.env|.*\.(?:pem|key|enc|dump|pfx))$/.test(name))continue
  if(entry.isDirectory()){walk(path,index);continue}
  if(!/\.(?:js|ts|mjs|cjs|wxss|wxml|json|md|html|css|ps1|sh|py|sql|yaml|yml|example|txt|svg)$|Dockerfile$/.test(name))continue
  const data=readFileSync(path,'utf8').replaceAll('\r\n','\n')
  const sha=createHash('sha256').update(data).digest('hex')
  files.push({index,rel,sha,lines:data.split('\n').length})
  if(index===0)sources.set(rel,sha)
  if(unique.has(sha))continue
  unique.add(sha)
  check(data,index+'/'+rel)
  if(index===0 && /\.(?:js|ts|mjs|wxss|wxml|sql)$/.test(name)){
   data.split('\n').forEach((l,i)=>{if(/\b(?:TODO|FIXME|HACK|XXX)\b|暂未实现|暂未开放|占位实现/.test(l))notes.push(rel+':'+(i+1))})
  }
 }
}
roots.forEach((root,index)=>{if(existsSync(root))walk(root,index)})
let history=0
const objects=git('rev-list','--objects','--all').split('\n').filter(l=>/^[a-f0-9]{40} .+\.(?:js|ts|mjs|py|sh|ps1|json|yaml|yml|sql|env|pem|md|txt|wxml|wxss)$/.test(l))
const input=objects.map(l=>l.slice(0,40)+'\n').join('')
const batch=execFileSync('git',['cat-file','--batch'],{input,maxBuffer:256<<20})
let pos=0
for(const line of objects){
 const end=batch.indexOf(10,pos)
 const size=Number(batch.toString('ascii',pos,end).split(' ')[2])
 pos=end+1
 check(batch.toString('utf8',pos,pos+size),line)
 pos+=size+1
 history++
}
const report={roots,history,total:files.length,unique:unique.size,notes,findings,files}
writeFileSync(out,JSON.stringify(report,null,1),{mode:0o600})
console.log(JSON.stringify({roots:roots.length,history,total:files.length,unique:unique.size,current:sources.size,notes,findings:findings.slice(0,10)}))
