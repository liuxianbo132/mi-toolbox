// Disposable test databases only. No connection URI, external calls or cleanup.
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const project = process.argv[2]
assert.match(project || '', /^mi-codex-[a-z0-9-]+$/)
const db = project + '-db-1'
const name = 'mi_restore_' + randomBytes(5).toString('hex')
const folder = mkdtempSync(join(tmpdir(), 'mi-csv-'))
const tables = 'households members locations items batches records allergies drug_allergy_links medication_plans medication_doses medication_plan_requests stock_intake_requests'.split(' ')
function run(app, args, input = '', negative = false) {
  const p = spawnSync(app, args, { input, encoding:'utf8', maxBuffer: 64 << 20 })
  if (negative) {
    assert.ok(p.status > 0, 'expected refusal')
    return p.stderr
  }
  if (p.status !== 0) throw new Error(p.stderr.slice(0, 350))
  return p.stdout
}
const exec = (args, input, negative) => run('docker', ['exec','-i',db,...args], input, negative)
const sql = (input, target = name, negative = false) => exec(['psql','-XAtq','-v','ON_ERROR_STOP=1','-U','mi_admin','-d',target],input,negative)
const source = 'mi_toolbox'
assert.equal(sql("SELECT bool_and(owner_id IN ('mi-local-a','mi-local-b')) FROM public.households",source).trim(), 't')
const copy = (t, database) => sql('COPY (SELECT * FROM public.' + t + ' ORDER BY 1,2) TO STDOUT WITH (FORMAT CSV,HEADER);', database)
const map = {}
// Keep the source stable by using a single repeatable-read snapshot for all exports.
const src = sql('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n' + tables.map(t =>
  "SELECT '---" + t + "---'; COPY (SELECT * FROM public." + t + " ORDER BY 1,2) TO STDOUT WITH (FORMAT CSV, HEADER);").join('\n') + '\nCOMMIT;',source)
for (const [i,t] of tables.entries()) {
  const csv = src.split('---' + t + '---\n')[1].split('---' + tables[i+1] + '---\n')[0]
  writeFileSync(join(folder,t+'.csv'), csv)
  map[t] = createHash('sha256').update(csv).digest('hex')
}
const load = (negative = false, ...extra) => run(process.execPath,[fileURLToPath(new URL('./migrate-workbuddy-csv.mjs',import.meta.url)),'--dir',folder,...extra],'',negative)
const script = load()
const ack = "SET mi.import_scope='isolated';\n"
sql('CREATE DATABASE ' + name, source)
sql(exec(['pg_dump','--schema-only','-U','mi_admin','-d',source]))
assert.match(sql(script, name, true), /acknowledgement required/)
assert.match(sql(ack + script.replace(/COMMIT;\s*$/, 'SELECT 1/0; COMMIT;'), name, true), /division by zero/)
assert.equal(sql('SELECT count(*) FROM public.households; SELECT is_called FROM public.households_id_seq').trim(), '0\nf')
console.log('PASS import guard and late transaction failure including sequence rollback')
sql(ack + script)
sql(ack + script)
for (const t of tables) assert.equal(createHash('sha256').update(copy(t, name)).digest('hex'),map[t],t)
assert.equal(sql('SELECT bool_and(relrowsecurity) FROM pg_class WHERE relnamespace=\'public\'::regnamespace AND relkind=\'r\'').trim(),'t')
assert.equal(sql("BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '{\"sub\":\"mi-local-b\"}'; SELECT count(*) FROM public.items WHERE household_id=(SELECT min(id) FROM public.households WHERE owner_id='mi-local-a'); ROLLBACK;").trim(),'0')
console.log('PASS double import, 12 table digests and RLS flags',name)
const f = join(folder,'households.csv')
const original = readFileSync(f,'utf8')
// 拒绝后 12 张表都必须保持导入时的状态，而不是只看 households
const assertTablesUnchanged = () => {
  for (const t of tables) assert.equal(createHash('sha256').update(copy(t, name)).digest('hex'), map[t], 'changed after refusal: ' + t)
}
// 只在新目标库的临时表构造样本。COPY 保留整条多行记录、NULL 和空串的区别。
const selected = "SELECT min(id) FROM pg_temp.fixture WHERE owner_id = 'mi-local-a'"
const householdCsv = mutation => sql(`BEGIN;
  CREATE TEMP TABLE fixture AS SELECT * FROM public.households;
  UPDATE pg_temp.fixture SET name = name || 'mi-local-a,"家庭"' || chr(10) || '第二行'
    WHERE id = (${selected});
  ${mutation}
  COPY (SELECT * FROM pg_temp.fixture ORDER BY 1,2) TO STDOUT WITH (FORMAT CSV, HEADER);
  ROLLBACK;`)
const nameSuffix = 'mi-local-a,""家庭""\n第二行"'
const drift = householdCsv('')
assert.ok(drift.includes(nameSuffix))
const wrongOwner = householdCsv(`UPDATE pg_temp.fixture SET owner_id = 'mi-different' WHERE id = (${selected});`)
assert.ok(wrongOwner.includes(nameSuffix))
writeFileSync(f, wrongOwner)
assert.match(load(true), /owner_mismatch/)
writeFileSync(f, drift)
assert.match(sql(ack + load(), name, true), /snapshot differs/)
assertTablesUnchanged()
const duplicate = householdCsv(`INSERT INTO pg_temp.fixture SELECT * FROM pg_temp.fixture WHERE id = (${selected});`)
assert.ok(duplicate.lastIndexOf(nameSuffix) > duplicate.indexOf(nameSuffix))
writeFileSync(f, duplicate)
assert.match(load(true),/dup_pk:households/)
writeFileSync(f,original)
assert.match(load(true,'--schema','invalid.name'),/invalid_schema/)
console.log('PASS drift refusal, duplicate primary key and schema rejection')
const path=join(folder,'files')
mkdirSync(path)
// 独立转换测试：不依赖源库是否已有照片，也不假定首图属于目标物品。
// 现场生成一张 PNG，按服务端同样的管线算出期望 JPEG，再与回读字节逐字节比对。
const requireServer = createRequire(new URL('../server/package.json', import.meta.url))
const sharp = requireServer('sharp')
const bytes = await sharp({ create:{ width:96, height:72, channels:3, background:{ r:214, g:232, b:201 } } }).png().toBuffer()
writeFileSync(join(path,'one.png'),bytes)
const expected = await sharp(bytes).rotate().flatten({ background:'#fff8ed' }).resize(960,960,{fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer()
assert.ok(expected.length > 0)
// 目标物品必须在导入后的库里存在，且与其 household 归属一致（不取源库首图、不猜归属）
const [item,household]=sql('SELECT i.id, i.household_id FROM items i JOIN members m ON m.household_id = i.household_id AND m.left_at IS NULL WHERE NOT i.is_deleted ORDER BY i.id, m.owner_id LIMIT 1').trim().split('|')
assert.match(item || '', /^[1-9][0-9]*$/)
assert.match(household || '', /^[1-9][0-9]*$/)
const record={item,household,file:'one.png',ref:'fixture',approved:true,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
const manifest=join(folder,'attachments.json'), out=join(folder,'photos.sql')
function prepare(rows,negative){
  writeFileSync(manifest,JSON.stringify(rows))
  return run(process.execPath,['scripts/prepare-attachments.mjs',manifest,out],'',negative)
}
for(const rows of [[{...record,file:'../one.png'}],[record,record],[{...record,sha256:'bad'}],[{...record,approved:false}]]){
  assert.match(prepare(rows,true),/REFUSED/)
}
prepare([record],false)
const files=readFileSync(out,'utf8')
assert.match(sql(files,name,true),/isolated target/)
assert.equal(sql('SELECT count(*) FROM mi_local.item_photos').trim(),'0')
assert.match(sql(ack+files.replace('VALUES ('+item+','+household+',','VALUES ('+item+',9999999,'),name,true),/file mapping mismatch/)
assert.equal(sql('SELECT count(*) FROM mi_local.item_photos').trim(),'0')
// 两次回读：字节必须与期望 JPEG 完全一致，格式为 jpeg，且每个 item 只有一行
const readPhoto=()=>Buffer.from(sql('SELECT encode(image,\'hex\') FROM mi_local.item_photos WHERE item_id='+item).trim(),'hex')
for(let i=1;i<=2;i++){
  sql(ack+files)
  const photo=readPhoto(), meta=await sharp(photo).metadata()
  assert.ok(photo.length>0 && photo.equals(expected),'photo bytes differ from expected conversion')
  assert.equal(meta.format,'jpeg')
  assert.equal(sql('SELECT count(*) FROM mi_local.item_photos WHERE item_id='+item).trim(),'1')
  console.log('PASS JPEG readback',i,photo.length,meta.width+'x'+meta.height)
}
// 冲突字节：把期望 hex 末尾改掉，导入必须拒绝且已存照片不变
const hex=expected.toString('hex')
assert.match(sql(ack+files.replace(hex,hex.slice(0,-4)+'0000'),name,true),/file mapping mismatch/)
assert.ok(readPhoto().equals(expected))
console.log('PASS file mapping, hash, consent, traversal, household binding, double import and conflicting photo')
// A former member can already be active in another household. Keep historical plan links.
sql(`INSERT INTO members (household_id,owner_id) VALUES (${household},'fixture-archived');
INSERT INTO medication_plans (household_id,item_id,member_id,times,start_date,end_date,status)
 SELECT ${household},${item},id,'["10:00"]',CURRENT_DATE,CURRENT_DATE,'cancelled' FROM members WHERE owner_id='fixture-archived';
UPDATE members SET left_at=now() WHERE owner_id='fixture-archived';
INSERT INTO members(household_id,owner_id) SELECT id,'fixture-archived' FROM households WHERE id<>${household} LIMIT 1;`)
for (const t of ['members','medication_plans'])writeFileSync(join(folder,t+'.csv'),copy(t,name))
const archived=name+'_history'
sql('CREATE DATABASE '+archived,source)
sql(exec(['pg_dump','--schema-only','-U','mi_admin','-d',source]),archived)
const history=load()
sql(ack+history,archived)
sql(ack+history,archived)
for(const t of tables)assert.equal(copy(t,archived),copy(t,name),t)
assert.equal(sql("SELECT count(*) FROM members WHERE owner_id='fixture-archived' AND left_at IS NOT NULL",archived).trim(),'1')
console.log('PASS archived member, cancelled plan and active membership in another household',archived)
