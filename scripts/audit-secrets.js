// 凭据/敏感值审计：把运行时生成的真实值与本轮证据文件逐一比对，只输出“命中文件:计数”，不输出值本身。
const { readFileSync, readdirSync, statSync } = require('node:fs')
const { join } = require('node:path')

const [stateDir, ...evidenceDirs] = process.argv.slice(2)

function collectValues(dir, out = []) {
  let entries = []
  try { entries = readdirSync(dir) } catch { return out }
  for (const name of entries) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) collectValues(full, out)
    else if (/\.(txt|log|json|env|key|dump|enc|yaml|example|md)$/i.test(name) || name === 'runtime.env' || name === 'backup.key') {
      try { out.push({ file: full, content: readFileSync(full, 'utf8') }) } catch { /* binary */ }
    }
  }
  return out
}

// 运行时生成值（凭据类）与已知敏感标记
const env = {}
for (const line of readFileSync(join(stateDir, 'runtime.env'), 'utf8').split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line)
  if (m) env[m[1]] = m[2]
}
const secretValues = [
  env.MI_FT_DB_PASSWORD, env.MI_FT_REST_PASSWORD, env.MI_FT_JOBS_PASSWORD, env.MI_FT_JWT_SECRET,
].filter(Boolean)
try { secretValues.push(readFileSync(join(stateDir, 'backup.key'), 'utf8').trim()) } catch { /* no key */ }
try {
  const ident = readFileSync(join(process.argv[3], 'family-encrypted-backup/synthetic-identity.txt'), 'utf8')
  for (const m of ident.matchAll(/^identity_(?:current|legacy)=(.*)$/gm)) secretValues.push(m[1])
} catch { /* no identity evidence yet */ }

const files = evidenceDirs.flatMap(dir => collectValues(dir))
const hits = []
for (const f of files) {
  for (const secret of secretValues) {
    if (f.content.includes(secret)) hits.push(`${f.file} (secret value found)`)
  }
  if (/Bearer [A-Za-z0-9._-]{20,}/.test(f.content)) hits.push(`${f.file} (bearer token)`)
  if (/appSecret|APP_SECRET=\w|session_key[=:][^\s<]/.test(f.content) && !/APP_SECRET=$/.test(f.content)) {
    if (/APP_SECRET=[0-9a-f]{32}/i.test(f.content) || /session_key[=:][^\s,<]/i.test(f.content)) hits.push(`${f.file} (appsecret/session_key literal)`)
  }
}

console.log(`files_scanned=${files.length}`)
console.log(`secret_values_checked=${secretValues.length}`)
if (hits.length) {
  console.log('HITS:')
  for (const h of new Set(hits)) console.log('  ' + h)
  process.exitCode = 1
} else {
  console.log('RESULT=CLEAN (no credential or sensitive literal in evidence)')
}
