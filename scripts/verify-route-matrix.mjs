import { readFileSync,writeFileSync,readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const read = f=>readFileSync(f,'utf8')
const routes=JSON.parse(read('app.json')).pages
const files = [...routes,...['components','custom-tab-bar'].flatMap(dir=>readdirSync(dir,{recursive:true}).filter(f=>f.endsWith('.wxml')).map(f=>dir+'/'+f.replaceAll('\\','/').slice(0,-5)))]
const rows=[], missing=[]
const business={
  home:'家庭、统计、今日用药、临期、入口',inventory:'搜索、筛选、批次、低库存',
  profile:'导出、成员、邀请、退出、主题、字号',scan:'条码命中、未命中、取消、手动',
  item:'编辑、照片、批次、位置、药品关联、流水、回收站','item-form':'校验、拍照降级、原子录入、重试',
  medication:'计划、确认、补记、漏服、历史','plan-form':'频次、时间、成员、幂等',
  adherence:'周月统计、漏服明细',trash:'恢复、彻底删除确认',allergy:'成员、分类、编辑、删除',
  locations:'增改删及被占用提示',records:'时间筛选、动作、月度汇总'
}
let count=0
for (const base of files){
  const js=read(base+'.js'), xml=read(base+'.wxml')
  const events=[...xml.matchAll(/\b(?:capture-)?(?:bind|catch):?([\w-]+)\s*=\s*["']([^"']+)["']/g)]
  const handlers = new Map()
  for (const m of events) {
    count++
    const key=m[2]
    if(!handlers.has(key))handlers.set(key,[])
    handlers.get(key).push(xml.slice(0,m.index).split('\n').length)
    if(!/^[a-zA-Z_$][\w$]*$/.test(key) || !new RegExp('\\b'+key+'\\s*(?:\\(|:)').test(js))missing.push(base+' '+key)
  }
  rows.push('|'+base+'|'+(business[base.split('/')[1]]||'组件')+'|'+Array.from(handlers,([k,v])=>k+'@'+v.join(',')).join(' · ')+'|')
}
const header = ['# 页面、业务与事件覆盖索引','','由 node scripts/verify-route-matrix.mjs 生成。@ 后为 WXML 行号。只确认事件引用与源码符号，交互验证另见 TEST-REPORT.md。','',
  routes.length+' 个路由，'+(files.length-routes.length)+' 个组件，'+count+' 处事件绑定。','','|路径|检查范围|处理函数与行号|','|---|---|---|']
writeFileSync('docs/ROUTE-MATRIX.md', [...header,...rows].join('\n')+'\n')
console.log(header[4])
assert.deepEqual(missing,[])
