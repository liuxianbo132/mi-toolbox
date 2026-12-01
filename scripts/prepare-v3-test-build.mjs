import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const repo = fileURLToPath(new URL('..', import.meta.url))
const previousTest = process.argv[2]
assert.ok(previousTest, 'Usage: node scripts/prepare-v3-test-build.mjs <existing test project>')
const testRoot = resolve(previousTest)
assert.notEqual(resolve(repo), testRoot)
const testAppId = 'wx4703afcc8d89627f'
const testCloudAppId = 'wbapp_aISKVHWdNbJs6OUmKDenQv'
const productionCloudAppId = 'wbapp_r53cbHLLmYxU6r3LT4wbA6'

function readJson(directory, filename) {
  return JSON.parse(readFileSync(join(directory, filename), 'utf8'))
}

function loadCloud(source, appId) {
  const module = { exports: {} }
  let sdkOptions
  runInNewContext(source, {
    module,
    wx: { getAccountInfoSync: () => ({ miniProgram: { appId } }) },
    require(id) {
      if (id === './workbuddy-cloud-diagnostics') return { createDiagnosticWx: (wx) => wx }
      assert.equal(id, '@tencent-ai/workbuddy-cloud-sdk/miniprogram')
      return { createMiniProgramWorkBuddyCloud: (options) => { sdkOptions = options } }
    },
  }, { timeout: 1000 })
  for (const key of ['endpoint', 'publishableKey', 'workBuddyOAuthClientId']) {
    assert.equal(sdkOptions[key], module.exports.publicConfig[key])
  }
  return module.exports.publicConfig
}

assert.equal(readJson(testRoot, 'project.config.json').appid, testAppId)
const project = readJson(repo, 'project.config.json')
assert.notEqual(project.appid, testAppId)
const production = loadCloud(readFileSync(join(repo, 'utils/cloud.js'), 'utf8'), project.appid)
assert.ok(production.workBuddyOAuthClientId.endsWith('_' + productionCloudAppId))
const config = loadCloud(readFileSync(join(testRoot, 'utils/cloud.js'), 'utf8'), testAppId)
assert.ok(config.workBuddyOAuthClientId.endsWith('_' + testCloudAppId))
assert.ok(config.publishableKey.startsWith('wbpk_' + testCloudAppId.slice('wbapp_'.length, 'wbapp_'.length + 5)))
assert.notEqual(config.publishableKey, production.publishableKey)
assert.equal(new URL(config.endpoint).protocol, 'https:')
assert.equal(new URL(config.endpoint).origin, new URL(production.endpoint).origin)

const testCloud = `const { createMiniProgramWorkBuddyCloud } = require('@tencent-ai/workbuddy-cloud-sdk/miniprogram')
const { createDiagnosticWx } = require('./workbuddy-cloud-diagnostics')

if (wx.getAccountInfoSync().miniProgram.appId !== '${testAppId}') {
  throw new Error('V3 test build requires the isolated test Mini Program AppID')
}

const publicConfig = ${JSON.stringify(config, null, 2)}
const cloud = createMiniProgramWorkBuddyCloud({ ...publicConfig, wx: createDiagnosticWx(wx) })
module.exports = { cloud, publicConfig }
`
assert.doesNotThrow(() => loadCloud(testCloud, testAppId))
assert.throws(() => loadCloud(testCloud, project.appid), /requires the isolated test Mini Program AppID/)
assert.ok(!testCloud.includes(productionCloudAppId) && !testCloud.includes(production.publishableKey))

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'app.js', 'app.json', 'app.wxss', 'assets',
  'components', 'custom-tab-bar', 'pages', 'utils', 'package.json', 'project.config.json', 'sitemap.json', 'theme.json'],
{ cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean)
const { darkmode, themeLocation } = readJson(repo, 'app.json')
if (darkmode) {
  assert.ok(files.includes(themeLocation), `Dark mode theme missing from test build: ${themeLocation}`)
  readJson(repo, themeLocation)
}
const output = mkdtempSync(join(tmpdir(), 'mi-toolbox-v3-test-'))
for (const file of files) {
  if (file === 'utils/cloud.js' || file === 'project.config.json') continue
  const target = join(output, file)
  mkdirSync(dirname(target), { recursive: true })
  cpSync(join(repo, file), target)
}
cpSync(join(repo, 'miniprogram_npm'), join(output, 'miniprogram_npm'), { recursive: true })
writeFileSync(join(output, 'utils/cloud.js'), testCloud)
project.appid = testAppId
project.projectname = 'xiaomi-toolbox-v3-test'
writeFileSync(join(output, 'project.config.json'), JSON.stringify(project, null, 2) + '\n')
const revision = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
console.log(`PASS: test-only config and AppID guard, source workspace HEAD ${revision}`)
console.log(output)
