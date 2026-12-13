// family-test 备份加解密：AES-256-GCM。密钥只从仓库外 key 文件读取，绝不打印。
// encrypt: node family-test-crypto.mjs encrypt <keyfile> <ivHex> <outfile> [maxBytes]
//          stdin=明文（流式、超限即拒），写 outfile、outfile.plainsha、outfile.plainsize
// decrypt: node family-test-crypto.mjs decrypt <keyfile> <infile> --stdout [expectedPlainShaHex] [maxBytes]
//          无任意明文写文件接口；输出只进 stdout（供管道进入独立 pg_restore）。
// 内存边界：读取前按 stat 实际大小拒绝超限（不全读）；非普通文件拒绝；读取过程中增长越界即中止；
//          解密在内存完成，真实峰值 ≈ 密文 + 解密分块 + 拼接副本 ≈ 3×cap（512MiB cap → 峰值 ~1.5GB）。
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, statSync, openSync, readSync, closeSync, fstatSync } from 'node:fs'

const DEFAULT_MAX_BYTES = 512 * 1024 * 1024
const [cmd, keyfile, a, b, expectedSha, maxBytesArg] = process.argv.slice(2)
const maxBytes = Number((cmd === 'encrypt' ? expectedSha : maxBytesArg) || DEFAULT_MAX_BYTES)

// 有界读取：先 stat 实际大小（超限在读取前拒绝），非普通文件拒绝，读取中增长越界即中止
// 有界读取：打开后 fstat 同一 fd 复核（普通文件、未超限）；单次预分配、按偏移连续读取；
// 提前 EOF 与读取期间越界增长都要报错。真实峰值：密文缓冲 + 解密副本 ≈ 2×cap。
function readBounded(file, cap) {
  const st = statSync(file)
  if (!st.isFile()) throw new Error(`input is not a regular file (${file})`)
  if (st.size > cap) throw new Error(`ciphertext exceeds memory cap (${st.size} > ${cap}); refused before reading`)
  const fd = openSync(file, 'r')
  try {
    const fst = fstatSync(fd)
    if (!fst.isFile()) throw new Error('input is not a regular file (fd)')
    if (fst.size > cap) throw new Error(`ciphertext exceeds memory cap (${fst.size} > ${cap})`)
    const buf = Buffer.alloc(fst.size)
    let total = 0
    while (total < fst.size) {
      const n = readSync(fd, buf, total, fst.size - total, null)
      if (n === 0) throw new Error(`early EOF during read (${total}/${fst.size})`)
      total += n
      if (total > cap) throw new Error(`input grew beyond memory cap during read (${total} > ${cap})`)
    }
    const probe = Buffer.alloc(1)
    if (readSync(fd, probe, 0, 1, null) > 0) throw new Error('input changed during read')
    return buf
  } finally {
    closeSync(fd)
  }
}

try {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('invalid maxBytes')
  const hex = readFileSync(keyfile, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('invalid key encoding')
  const key = Buffer.from(hex, 'hex')
  if (key.length !== 32) throw new Error('key must be 32 bytes hex')

  if (cmd === 'encrypt') {
    if (!/^[a-f0-9]{24}$/i.test(a)) throw new Error('invalid IV')
    const iv = Buffer.from(a, 'hex')
    if (iv.length !== 12) throw new Error('iv must be 12 bytes hex')
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const hash = createHash('sha256')
    const parts = []
    let total = 0
    process.stdin.on('data', d => {
      total += d.length
      if (total > maxBytes) {
        console.error('plaintext exceeds memory cap; refusing')
        process.exit(1)
      }
      hash.update(d); parts.push(cipher.update(d))
    })
    process.stdin.on('end', () => {
      try {
        parts.push(cipher.final())
        const header = Buffer.from(`${a}\n${cipher.getAuthTag().toString('hex')}\n`)
        const opts = { flag: 'wx', mode: 0o600 }
        writeFileSync(b, Buffer.concat([header, ...parts]), opts)
        writeFileSync(b + '.plainsha', hash.digest('hex') + '\n', opts)
        writeFileSync(b + '.plainsize', `${total}\n`, opts)
      } catch (e) { console.error('encrypt failed: ' + e.message); process.exitCode = 1 }
    })
  } else if (cmd === 'decrypt') {
    // 明文写文件接口已移除：输出只支持 --stdout（管道）
    if (b !== '--stdout') throw new Error('usage: decrypt <keyfile> <infile> --stdout [expectedPlainShaHex] [maxBytes]')
    const data = readBounded(a, maxBytes + 58)
    const n1 = data.indexOf(0x0a)
    const n2 = data.indexOf(0x0a, n1 + 1)
    if (n1 < 0 || n2 < 0) throw new Error('bad encrypted header')
    const ivHex = data.subarray(0, n1).toString()
    if (!/^[a-f0-9]{24}$/i.test(ivHex)) throw new Error('invalid IV')
    const tagHex = data.subarray(n1 + 1, n2).toString()
    if (!/^[0-9a-f]{32}$/i.test(tagHex)) throw new Error('GCM tag must be 16 bytes hex')
    const body = data.subarray(n2 + 1)
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
    const plain = Buffer.concat([decipher.update(body), decipher.final()])
    const digest = createHash('sha256').update(plain).digest('hex')
    if (expectedSha !== undefined && digest !== expectedSha) throw new Error('plaintext digest mismatch')
    process.stdout.write(plain)
  } else {
    throw new Error('usage: encrypt|decrypt')
  }
} catch (e) {
  console.error('crypto failed: ' + e.message)
  process.exit(1)
}
