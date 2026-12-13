// Local synthetic TLS fixture only. No host certificate files or trust-store changes.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import https from 'node:https'
import assert from 'node:assert/strict'
const [project]=process.argv.slice(2)
assert.match(project||'',/^mi-rehearsal-[a-z0-9-]+$/)
const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
const name='mi-https-test-'+randomBytes(5).toString('hex')
const server=project+'-api-1'
assert.equal(docker(['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',server]),project)
const config=readFileSync('ops/nginx.conf.example','utf8').replace('127.0.0.1:45510',server+':3000').replaceAll('/etc/mi/','/run/mi/').replace('listen 443 ssl','listen 8443 ssl')
const pair=execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','21','-subj','/CN=api.example.org','-addext','subjectAltName=DNS:api.example.org','-keyout','-','-out','-'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
const cert=pair.slice(pair.indexOf('-----BEGIN CERTIFICATE-----'))
const key=pair.slice(0,pair.indexOf('-----BEGIN CERTIFICATE-----'))
docker(['run','-d','--name',name,'--network',project+'_edge','--tmpfs','/run/mi:mode=0700','-p','127.0.0.1::8443','--entrypoint','sleep','nginx:1.28-alpine','300'])
try{
  for(const [path,data] of [['private.pem',key],['fullchain.pem',cert],['proxy.conf',config]]){
    docker(['exec','-i',name,'sh','-c','umask 077; cat > /run/mi/'+path],data)
  }
  docker(['exec','-i',name,'sh','-c','cat > /run/mi/nginx.conf'],'events {} http { include /run/mi/proxy.conf; }')
  docker(['exec',name,'nginx','-t','-c','/run/mi/nginx.conf'])
  docker(['exec',name,'nginx','-c','/run/mi/nginx.conf'])
  const port=Number(docker(['port',name,'8443/tcp']).split(':').at(-1))
  const check=(path,host='api.example.org',maxVersion='TLSv1.3')=>new Promise((resolve,reject)=>{
    const req=https.request({hostname:'127.0.0.1',servername:'api.example.org',port,agent:false,
      method:path.startsWith('/auth/')?'POST':'GET',headers:{host},ca:cert,path,maxVersion,minVersion:'TLSv1.2',
      signal:AbortSignal.timeout(6000)},res=>{
      const {authorized}=res.socket
      const version=res.socket.getProtocol()
      let body=''
      res.on('data',b=>{body+=b})
      res.on('end',()=>resolve([res.statusCode,authorized,version,body]))
    })
    req.on('error',reject)
    req.end()
  })
  for(const v of ['TLSv1.2','TLSv1.3']) assert.deepEqual(await check('/health',undefined,v),[200,true,v,'{"ready":true}'])
  for(const [url,status] of [['/data/items',401],['/photos/1',401],['/auth/development',404],['/admin',404]]){
    assert.equal((await check(url))[0],status,url)
  }
  assert.equal((await check('/health','other.example.org'))[0],421)
  console.log('PASS nginx -t, TLS 1.2 + 1.3, synthetic CA and hostname validation, proxy health, unauthenticated reads, development and admin denial, Host check')
}finally{docker(['stop','-t','1',name])}
