import assert from 'node:assert/strict'
import {createFamilyClient} from '../utils/family-api-client.js'
const origin='https://family.example.org',appId='wx0123456789abcdef'
let stored,calls=0,respond,logout,login,owner='a'
const wx={
  getStorageSync:()=>stored, setStorageSync:(_,v)=>{stored=v}, removeStorageSync:()=>{stored=null},
  login:({success})=>{login=()=>success({code:'fresh'})},
  request:({url,success,header,fail})=>{
    if(url.endsWith('/auth/wechat')){
      calls++
      success({statusCode:200,data:{accessToken:'t'+calls,user:{id:owner},expiresAt:Date.now()+3600000}})
    }else if(url.endsWith('/auth/logout')){logout=header.Authorization;success({statusCode:204,data:''})}
    else respond=(code)=>code?success({statusCode:code,data:[]}):fail()
  }
}
const api=createFamilyClient(wx,{baseUrl:origin,binding:{origin,appId}})
const a=api.auth
await a.signInWithWechat('first',appId)
stored.expiresAt=Date.now()+30000
const renewing=[a.getSession(),a.getSession()]
login()
assert.deepEqual((await Promise.all(renewing)).map(r=>r.data.accessToken),['t2','t2'])
assert.equal(calls,2)
const stale=api.photos.read(1)
await a.signOut()
assert.equal(logout,'Bearer t2')
await a.signInWithWechat('next')
respond(401)
assert.equal((await stale).error.code,'SESSION_CHANGED')
assert.equal(stored.accessToken,'t3')
const offline=api.photos.read(1)
respond(0)
assert.equal((await offline).error.code,'LOCAL_API_UNAVAILABLE')
assert.equal(stored.accessToken,'t3')
stored.expiresAt=Date.now()+30000
const cancelled=a.getSession()
await a.signOut()
login()
assert.equal((await cancelled).data,null)
await a.signInWithWechat('fourth')
stored.expiresAt=Date.now()+30000
owner='b'
const mismatch=a.getSession()
login()
assert.equal((await mismatch).data,null)
assert.equal(stored,null)
console.log('PASS single-flight renewal, logout, late 401, offline, cancellation and changed identity')
