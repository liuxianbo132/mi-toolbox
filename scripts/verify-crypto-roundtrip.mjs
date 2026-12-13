// 加解密往返回归：>2MiB 非重复数据字节级一致；坏摘要不产出；小样本/坏 tag/超限保留。
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const results = []
const check = (name, pass, detail) => {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${detail}`)
}
const crypto = (args, input) => spawnSync('node',
  [join(ROOT, 'scripts/family-test-crypto.mjs'), ...args],
  { input, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 })

const dir = mkdtempSync(join(tmpdir(), 'mi-roundtrip-'))
{
  const keyfile = join(dir, 'key')
  writeFileSync(keyfile, randomBytes(32).toString('hex'))

  // >2MiB 非重复数据
  const plain = randomBytes(3 * 1024 * 1024 + 7)
  const iv = randomBytes(12).toString('hex')
  const enc = join(dir, 'db.dump.enc')
  const encRun = crypto(['encrypt', keyfile, iv, enc], plain)
  const plainSha = createHash('sha256').update(plain).digest('hex')
  check('encrypt_large', encRun.status === 0 && readFileSync(enc + '.plainsha', 'utf8').trim() === plainSha &&
    readFileSync(enc + '.plainsize', 'utf8').trim() === String(plain.length),
    `exit=${encRun.status} size=${plain.length}`)

  const dec = crypto(['decrypt', keyfile, enc, '--stdout', plainSha])
  const outSha = createHash('sha256').update(dec.stdout).digest('hex')
  check('decrypt_large_byte_exact', dec.status === 0 && dec.stdout.equals(plain) && outSha === plainSha,
    `bytes=${dec.stdout.length} shaMatch=${outSha === plainSha}`)

  const badSha = crypto(['decrypt', keyfile, enc, '--stdout', '0'.repeat(64)])
  check('wrong_digest_no_output', badSha.status !== 0 && badSha.stdout.length === 0,
    `exit=${badSha.status} stdout=${badSha.stdout.length}`)

  // 小样本
  const small = randomBytes(97)
  const iv2 = randomBytes(12).toString('hex')
  const smallEnc = join(dir, 'small.enc')
  const smallSha = createHash('sha256').update(small).digest('hex')
  const e2 = crypto(['encrypt', keyfile, iv2, smallEnc], small)
  const d2 = crypto(['decrypt', keyfile, smallEnc, '--stdout', smallSha])
  check('small_sample_roundtrip', e2.status === 0 && d2.status === 0 && d2.stdout.equals(small),
    `bytes=${d2.stdout.length}`)

  // 坏 tag（15 字节）
  const data = readFileSync(enc)
  const n1 = data.indexOf(0x0a), n2 = data.indexOf(0x0a, n1 + 1)
  const badTag = Buffer.concat([data.subarray(0, n1 + 1), Buffer.from('a'.repeat(30) + '\n'), data.subarray(n2 + 1)])
  const badTagEnc = join(dir, 'bad-tag.enc')
  writeFileSync(badTagEnc, badTag)
  const d3 = crypto(['decrypt', keyfile, badTagEnc, '--stdout'])
  check('bad_tag_rejected', d3.status !== 0 && (d3.stderr || '').toString().includes('GCM tag must be 16 bytes hex') &&
    d3.stdout.length === 0, `exit=${d3.status}`)

  // 超限（读取前拒绝）
  const d4 = crypto(['decrypt', keyfile, enc, '--stdout', '', '10'])
  check('over_cap_rejected', d4.status !== 0 && (d4.stderr || '').toString().includes('exceeds memory cap') &&
    d4.stdout.length === 0, `exit=${d4.status}`)

  const snapshot = {
    generated_at: new Date().toISOString(),
    summary: { total: results.length, passed: results.filter(r => r.pass).length },
    results,
  }
  mkdirSync(join(ROOT, 'reports/family-encrypted-backup'),{ recursive:true })
  writeFileSync(join(ROOT, 'reports/family-encrypted-backup/crypto-roundtrip.json'),
    JSON.stringify(snapshot, null, 2) + '\n')
  console.log(`SUMMARY ${snapshot.summary.passed}/${snapshot.summary.total} PASS`)
  process.exitCode = results.every(r => r.pass) ? 0 : 1
}
