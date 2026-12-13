import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
const [port, mode='write'] = process.argv.slice(2)
assert.match(port,/^45\d{3}$/)
const base = 'http://127.0.0.1:'+port
const call = async (token, path, body, method=body ? 'POST':'GET') => {
  const res = await fetch(base+path,{method,headers:{...(token ? {authorization:'Bearer '+token}:{}),
    ...(body ? {'content-type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(10000),body:body ? JSON.stringify(body):undefined})
  const text = await res.text()
  return {status:res.status,data:text ? JSON.parse(text) : null}
}
const ok = async (...args) => {
  const {status,data} = await call(...args)
  assert.ok(status>=200 && status<300, args[1].split('?')[0] + ' HTTP ' + status + ' ' + data?.code)
  return data
}
const login = async account => {
  const data = await ok(null,'/auth/development',{account})
  assert.equal(data.user.id,'mi-local-'+account)
  return data.accessToken
}
const a = await login('a'), b = await login('b')
const [ma] = await ok(a,'/data/members?select=id,household_id&owner_id=eq.mi-local-a')
const [mb] = await ok(b,'/data/members?select=id,household_id&owner_id=eq.mi-local-b')
assert.notEqual(ma.household_id,mb.household_id)
const [item] = await ok(a,'/data/items?select=id&order=id.asc&limit=1')
const path = '/photos/'+item.id
assert.equal((await call(null,path)).status,401)
assert.equal((await call(b,path)).status,404)
assert.equal((await call(a,'/data/rpc/read_item_photo',{p_item:item.id})).status,404)
const image = readFileSync(new URL('../assets/illustrations/v3/mascot/home-brand-avatar.png',import.meta.url)).toString('base64')
if (mode === 'write') {
  assert.equal((await call(b,path,{image},'PUT')).status,404)
  assert.equal((await call(a,path,{image:'AAAA'},'PUT')).status,422)
  assert.equal((await call(a,path,{image:'A'.repeat(3200000)},'PUT')).status,413)
  assert.equal((await ok(a,path,{image},'PUT')).saved,true)
  assert.equal((await call(a,'/data/items',{name:'forbidden'},'PATCH')).status,400)
  assert.equal((await call(a,'/data/records',{household_id:ma.household_id,owner_id:'mi-local-b',action:'use'})).status,403)
  assert.equal((await call(b,'/data/allergies',{member_id:ma.id,household_id:ma.household_id,allergen:'fixture',category:'food'})).status,403)
  for (const category of ['drug','food','other']) {
    const rows = await ok(a,'/data/allergies',{member_id:ma.id,household_id:ma.household_id,allergen:'fixture-'+category,category})
    assert.equal(rows[0].category,category)
  }
  console.log('PASS limits, non-image rejection, RLS writes, actor and single-row constraints')
}
const jpg = Buffer.from((await ok(a,path)).image,'base64')
assert.equal(jpg.subarray(0,3).toString('hex'),'ffd8ff')
assert.equal((await call(b,path)).status,404)
assert.deepEqual(await ok(b,'/data/allergies?member_id=eq.'+ma.id),[])
assert.equal((await ok(a,'/data/allergies?member_id=eq.'+ma.id)).length,3)
assert.ok((await ok(a,'/data/medication_doses?status=eq.taken')).length)
assert.deepEqual(await ok(b,'/data/medication_plans?member_id=eq.'+ma.id),[])
assert.deepEqual(await ok(b,'/data/items?id=eq.'+item.id),[])
console.log('PASS photo, medication and allergy read isolation, image sha256='+createHash('sha256').update(jpg).digest('hex'))
