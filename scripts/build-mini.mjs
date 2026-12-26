// Generate a separate native mini-program. Never include the old SDK or server tree.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { validateFamilyConfig } from '../utils/family-trial-config.js'
const root = fileURLToPath(new URL('../',import.meta.url))
const [profile,endpoint,destination] = process.argv.slice(2)
assert.ok(['simulator','trial','release'].includes(profile) && destination,'build-mini.mjs simulator|trial|release origin NEW_OUTPUT_DIRECTORY')
const out = resolve(destination)
const local = profile === 'simulator'
const project = JSON.parse(readFileSync(join(root,'project.config.json')))
const appId = local ? (process.argv.includes('--registered-devtools') ? project.appid : 'wx4703afcc8d89627f') : project.appid
const config = validateFamilyConfig({ enabled:true, appId, apiBaseUrl:endpoint })
assert.ok(!config.invalid && (local ? /^http:\/\/127\.0\.0\.1:/.test(config.apiBaseUrl) : config.apiBaseUrl.startsWith('https://')), 'Invalid origin for profile')
const previewRel = relative(join(root,'.preview'),out)
const inPreview = local && !!previewRel && !previewRel.startsWith('..') && !isAbsolute(previewRel)
assert.ok(!existsSync(out) && (inPreview || relative(root,out).startsWith('..' + sep) || isAbsolute(relative(root,out))), 'Output must be new and outside repository (or under .preview/ for simulator)')
const omit = new Set(['utils/cloud.js','utils/workbuddy-cloud-diagnostics.js', ...project.packOptions.ignore.map(i=>i.value)])
mkdirSync(out,{recursive:true})
for (const file of ['app.js','app.json','app.wxss','sitemap.json','theme.json','components','custom-tab-bar','pages','assets','utils']) {
  cpSync(join(root,file),join(out,file),{ recursive:true,filter(path) {
    const key = relative(root,path).split(sep).join('/')
    if (omit.has(key) || key === 'components/login-panel') return false
    if (local && key.startsWith('utils/family-')) return false
    if (!local && key === 'utils/local-auth.js') return false
    return true
  }})
}
const write = (name,content) => writeFileSync(join(out,name),content+'\n')
const read = name => readFileSync(join(out,name),'utf8')
if (local) {
  write('utils/backend-environment.js',`function backendEnvironment(wx) {
  const p = wx.getAccountInfoSync().miniProgram
  const permitted = p.appId === '${appId}' && p.envVersion === 'develop' && wx.getDeviceInfo().platform === 'devtools'
  return {provider:'local',baseUrl:permitted ? '${config.apiBaseUrl}' : ''}
}
module.exports = {backendEnvironment}`)
  write('utils/cloud.js', "const env = require('./backend-environment').backendEnvironment(wx)\nmodule.exports = {cloud:require('./local-api-client').createLocalClient(wx,env.baseUrl)}")
} else {
  write('utils/family-trial-config.js',read('utils/family-trial-config.js').replace(/const config = \{[^}]*\}/,'const config = '+JSON.stringify(config)))
  write('utils/cloud.js', "const env = require('./backend-environment').backendEnvironment(wx)\nmodule.exports = {cloud:require('./family-api-client').createFamilyClient(wx,env.provider === 'family' ? env : {baseUrl:''})}")
  write('utils/local-api-client.js',read('utils/local-api-client.js')
    .replace("const { createLocalAuth } = require('./local-auth')",'')
    .replace("typeof staging === 'function' ? staging(wx, request) : createLocalAuth(wx, request, staging, baseUrl)",'authFactory(wx, request)')
    .replace('staging = false','authFactory'))
  write('utils/backend-environment.js',read('utils/backend-environment.js')
    .replace(/^const isolatedAppId = .*$/m,'')
    .replace(/  if \(!miniProgram \|\| miniProgram\.appId !== isolatedAppId\)[\s\S]+?\n\}/,
      "  return {provider:'family',baseUrl:'',rejected:'FAMILY_CONFIG_INVALID'}\n}"))
  write('app.js',read('app.js').replace(/^.*signInDevelopment.*$/m,''))
}
project.appid = appId
project.projectname = 'mi-independent-' + profile
project.setting.urlCheck = !local
project.setting.packNpmManually = false
project.setting.packNpmRelationList = []
project.packOptions = {ignore:[],include:[]}
write('project.config.json',JSON.stringify(project,null,2))
let bytes = 0
for (const file of readdirSync(out,{recursive:true})) {
  const st = statSync(join(out,file))
  if (!st.isFile()) continue
  bytes += st.size
  if (!/\.js$/.test(file)) continue
  const src = read(file)
  assert.doesNotMatch(src,/workbuddy\.host|wbpk_|@tencent-ai|MI_WECHAT_APP_SECRET/)
  if (!local) assert.doesNotMatch(src,/signInDevelopment|\/auth\/development|createLocalAuth|http:\/\/127\.0\.0\.1|require\(['"]\.\/local-auth/)
}
console.log(JSON.stringify({profile,out,bytes,urlCheck:project.setting.urlCheck}))
