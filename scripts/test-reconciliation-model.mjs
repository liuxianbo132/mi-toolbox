// 离线对账模型测试：不依赖 Docker/PG，验证结构摘要在成员 id 参与、jsonb 规范化后，
// 同人数换账号/角色/家庭/户主/成员 id 都会被区分，且与 SQL 口径一致。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// 与 SQL 同源：jsonb_build_array(hid, member_id, owner_id, role, household_owner_id)::text
// Postgres jsonb 文本用 ", " 分隔、字符串加双引号、数字不加引号。
const jsonbLine = r => '[' + [
  r.household_id, r.member_id, JSON.stringify(r.owner_id), JSON.stringify(r.role), JSON.stringify(r.household_owner_id),
].join(', ') + ']'
const canonical = rows => rows.slice().sort((a, b) => a.member_id - b.member_id).map(jsonbLine).join('\n')
const digest = rows => createHash('sha256').update(canonical(rows)).digest('hex')

const base = [
  { household_id: 1, member_id: 10, owner_id: 'mi-local-a', role: 'owner', household_owner_id: 'mi-local-a' },
  { household_id: 1, member_id: 11, owner_id: 'mi-local-b', role: 'member', household_owner_id: 'mi-local-a' },
]

let pass = 0, fail = 0
const ok = (name, cond) => { if (cond) { console.log('PASS ' + name); pass++ } else { console.log('FAIL ' + name); fail++ } }

ok('stable-order-independent', digest(base) === digest([...base].reverse()))
ok('jsonb-shape', canonical(base).includes('[1, 10, "mi-local-a", "owner", "mi-local-a"]'))

const accountSwap = [base[0], { ...base[1], owner_id: 'mi-local-c' }]
ok('reject-account-swap', digest(accountSwap) !== digest(base))

const roleSwap = [{ ...base[0], role: 'member' }, { ...base[1], role: 'owner' }]
ok('reject-role-swap', digest(roleSwap) !== digest(base))

const householdSwap = base.map(r => ({ ...r, household_id: 2 }))
ok('reject-household-swap', digest(householdSwap) !== digest(base))

const ownerSwap = [{ ...base[0], household_owner_id: 'mi-local-b' }, { ...base[1], household_owner_id: 'mi-local-b' }]
ok('reject-household-owner-swap', digest(ownerSwap) !== digest(base))

// 成员 id 参与：同内容但 id 被换（例如恢复后重建行）摘要必须变化
const memberIdSwap = [{ ...base[0], member_id: 11 }, { ...base[1], member_id: 10 }]
ok('reject-member-id-swap', digest(memberIdSwap) !== digest(base))

ok('accept-identical', digest(JSON.parse(JSON.stringify(base))) === digest(base))

const sql = readFileSync(new URL('../sql/drills/2026-12-13-restore-hardening.sql', import.meta.url), 'utf8')
ok('sql-uses-jsonb-array', sql.includes('jsonb_build_array(m.household_id, m.id, m.owner_id, m.role, h.owner_id)'))
ok('sql-orders-by-member-id', sql.includes("ORDER BY member_id"))
ok('sql-requires-run-binding', sql.includes("a.run_id = :'run_id'") && sql.includes("a.backup_sha256 = :'backup_sha256'"))
ok('sql-rejects-history-only', sql.includes('PASS run-bound-attestation'))

console.log(`RECONCILIATION_MODEL=${fail === 0 ? 'OK' : 'FAIL'} pass=${pass} fail=${fail}`)
process.exit(fail === 0 ? 0 : 1)
