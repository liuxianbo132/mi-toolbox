// 离线静态检查：初始化必须是单一外层事务，后置迁移自带的事务包裹必须被剥离。
import { readFileSync } from 'node:fs'

const init = readFileSync(new URL('../server/src/init.ts', import.meta.url), 'utf8')
const late = ['18-invite-rotation', '19-restore-attestation'].map(n =>
  readFileSync(new URL('../sql/' + n + '.sql', import.meta.url), 'utf8'))

let pass = 0, fail = 0
const ok = (n, c) => { if (c) { console.log('PASS ' + n); pass++ } else { console.log('FAIL ' + n); fail++ } }

ok('single-outer-begin', (init.match(/'BEGIN'/g) || []).length + (init.match(/BEGIN'\)/g) || []).length <= 2)
ok('outer-begin-present', init.includes("await db.query('BEGIN')"))
ok('outer-commit-present', init.includes("await db.query('COMMIT')"))
ok('late-migrations-stripped', init.includes("t !== 'BEGIN;'") && init.includes("t !== 'COMMIT;'"))
ok('rollback-on-error-present', init.includes("await db.query('ROLLBACK')"))
ok('migration-files-carry-wrappers', late.every(sql => /^BEGIN;/m.test(sql) && /^COMMIT;/m.test(sql)))

console.log(`INIT_TRANSACTION=${fail === 0 ? 'OK' : 'FAIL'} pass=${pass} fail=${fail}`)
process.exit(fail === 0 ? 0 : 1)
