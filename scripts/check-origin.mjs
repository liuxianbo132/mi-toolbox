import {request} from 'node:https'
import {validateFamilyConfig} from '../utils/family-trial-config.js'
import assert from 'node:assert/strict'
const [apiBaseUrl]=process.argv.slice(2)
const {apiBaseUrl:origin}=validateFamilyConfig({enabled:true,appId:'wx0000000000000000',apiBaseUrl})
assert.ok(origin?.startsWith('https://'),'A valid HTTPS origin is required')
for (const [path,expected] of [['/health',200],['/data/items?limit=1',401],['/photos/1',401],['/auth/development',404]]) {
  await new Promise((resolve,reject)=>{
    const method=path.startsWith('/auth/')?'POST':'GET'
    const req=request(origin+path,{method,minVersion:'TLSv1.2',rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(10000)},res=>{
      try{
        const cert=res.socket.getPeerCertificate()
        const days=Math.floor((Date.parse(cert.valid_to)-Date.now())/86400000)
        assert.ok(res.socket.authorized && days>=14,'Certificate trust or renewal threshold')
        assert.equal(res.statusCode,expected,path)
        let body=''
        res.setEncoding('utf8')
        res.on('data',s=>{if(body.length<1024)body+=s})
        res.on('end',()=>{
          if(path==='/health' && body.trim()!=='{"ready":true}')return reject(Error('Not ready'))
          console.log(path,expected,'certDays',days)
          resolve()
        })
        res.on('error',reject)
      }catch(e){res.resume();reject(e)}
    })
    req.on('error',reject)
    req.end()
  })
}
