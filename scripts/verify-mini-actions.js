// Actual simulator and local API. Test data is retained. No camera or native modal stubs.
const assert=require('node:assert/strict')
const automator=require('miniprogram-automator')
const fs=require('node:fs')
const {join}=require('node:path')
const [port,out,stage='all']=process.argv.slice(2)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function run(){
  assert.match(port,/^\d{4,5}$/)
  const mp=await automator.connect({wsEndpoint:'ws://127.0.0.1:'+port})
  let p,original
  const events=[]
  const errors=[]
  mp.on('exception',()=>errors.push('exception'))
  mp.on('console',e=>{if(e.type==='error')errors.push('console')})
  const enter=async (name,query='')=>{
    p=await mp.reLaunch('/pages/'+name+'/'+name+query)
    await sleep(950)
    assert.equal(p.path,'pages/'+name+'/'+name)
  }
  const pass=async name=>{
    console.log('PASS',name)
    events.push({name,at:new Date()})
    fs.writeFileSync(join(out,name+'.png'),Buffer.from(await mp.screenshot({}),'base64'))
  }
  const tap=async selector=>{
    const el=await p.$(selector)
    assert.ok(el,selector)
    await el.tap()
    await sleep(650)
  }
  const input=async (s,v)=>{await (await p.$(s)).input(v);await sleep(200)}
  const dispatch=(key,arg={})=>mp.evaluate((method,args)=>getCurrentPages().slice(-1)[0][method](args),key,arg)
  const component=(id,key,arg)=>mp.evaluate((sel,method,args)=>getCurrentPages().slice(-1)[0].selectComponent(sel)[method](args),id,key,arg)
  const detail=value=>({detail:{value}})
  const batch=async (id,qty)=>{
    const el=await p.$(id)
    await component(id,'onExpiryChange',detail('2028-01-12'))
    await component(id,'onQuantityInput',detail(qty))
    await component(id,'onUnitInput',detail('盒'))
  }
  const tag=String(Date.now()).slice(-6)
  try{
    original=await mp.evaluate(async()=>{
      const a=getApp()
      return {local:(await a.ensureSession()).data?.user?.id==='mi-local-a',theme:a.getThemeMode(),large:a.globalData.largeText}
    })
    assert.ok(original.local)
    assert.ok(!fs.existsSync(out))
    fs.mkdirSync(out,{recursive:true})
    if(['all','inventory'].includes(stage)){
      await enter('locations')
      const loc='测试柜'+tag
      await input('.location-add-row input',loc)
      await tap('.location-add-row button')
      assert.ok((await p.data()).locations.some(l=>l.name===loc),'location')
      await pass('location-created')
      await enter('scan')
      await tap('.btn-ghost')
      p=await mp.currentPage()
      assert.equal(p.path,'pages/item-form/item-form')
      await tap('.save-bar button')
      assert.ok((await p.data()).saveError,'empty form')
      const name='测试牛奶'+tag
      await input('.entry-card input',name)
      await dispatch('onUnitInput',detail('盒'))
      await batch('#batchForm','3')
      await component('#batchForm','onLocationChange',detail('1'))
      await pass('manual-entry')
      await tap('.save-bar button')
      await sleep(1300)
      await enter('inventory')
      await input('.inv-input',name)
      await sleep(700)
      assert.equal((await p.data()).visibleItems[0]?.name,name,'inventory readback')
      await pass('search')
      await tap('.inv-card-main')
      p=await mp.currentPage()
      assert.equal(p.path,'pages/item/item')
      assert.equal((await p.data()).activeBatches.length,1)
      await dispatch('toggleAddBatch')
      await sleep(300)
      await batch('#addBatchForm','2')
      await tap('.add-save')
      assert.equal((await p.data()).activeBatches.length,2,'new batch')
      await pass('two-batches')
      await tap('.detail-edit')
      await dispatch('onEditName',detail(name+'新'))
      await dispatch('saveEdit')
      await sleep(900)
      assert.equal((await p.data()).item.name,name+'新','edit')
      await pass('edited')
    }
    if(['all','health'].includes(stage)){
      await enter('allergy')
      await dispatch('onCategoryChange',detail(1))
      await input('.allergy-entry input','样例'+tag)
      await tap('.allergy-entry button')
      const a=(await p.data()).allergens.find(v=>v.allergen==='样例'+tag)
      assert.ok(a,'allergy')
      await dispatch('classifyAllergen',{...detail(2),currentTarget:{dataset:{id:a.id}}})
      await sleep(700)
      assert.equal((await p.data()).allergens.find(v=>v.id===a.id)?.category,'other')
      await pass('allergy-reclassified')
      await tap('.allergen-name')
      const editId=(await p.data()).editingId
      assert.ok(editId)
      await input('.allergy-edit','核对'+tag)
      await tap('.allergy-save')
      await enter('allergy')
      assert.equal((await p.data()).allergens.find(v=>v.id===editId)?.allergen,'核对'+tag)
      await pass('allergy-edit')
    }
    if(['all','health','plan'].includes(stage)){
      await enter('medication')
      const count=(await p.data()).activePlans.length
      p=await mp.navigateTo('/pages/plan-form/plan-form?item_id=1')
      await sleep(1250)
      await dispatch('onMemberChange',detail(1))
      await dispatch('onTimeChange',{...detail('23:59'),currentTarget:{dataset:{index:0}}})
      await dispatch('onEndChange',detail((await p.data()).startDate))
      await sleep(700)
      await pass('plan-entry')
      await tap('.save-btn')
      await sleep(1300)
      p=await mp.currentPage()
      assert.equal(p.path,'pages/medication/medication','plan navigation')
      assert.equal((await p.data()).activePlans.length,count+1,'plan readback')
      await pass('plan-saved')
    }
    await enter('profile')
    const buttons=await p.$$('.theme-option')
    await buttons[2].tap()
    await sleep(400)
    assert.equal((await p.data()).themeMode,'dark')
    await dispatch('onlargetextchange',detail(true))
    await sleep(400)
    assert.equal((await p.data()).largeText,true)
    await pass('theme-large')
    assert.deepEqual(errors,[])
  }finally{
    if(original?.local){
      if(events.length)fs.writeFileSync(join(out,'results.json'),JSON.stringify({events,errors},null,2))
      await mp.evaluate((mode,large)=>{getApp().setThemeMode(mode);getApp().setLargeText(large)},original.theme,original.large)
    }
    mp.disconnect()
  }
}
run().catch(e=>{console.error(e.message,e.stack.split('\n').filter(s=>s.includes('verify-mini-actions')).at(-1));process.exitCode=1})
