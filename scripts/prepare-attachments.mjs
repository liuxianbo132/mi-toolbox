// Offline only. Input is a private operator-reviewed manifest and the adjacent files/ folder.
import { createRequire } from 'node:module'
import { readFileSync,writeFileSync,realpathSync,readdirSync,lstatSync } from 'node:fs'
import { dirname,join,resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const sharp=createRequire(new URL('../server/package.json',import.meta.url))('sharp')
const digest=b=>createHash('sha256').update(b).digest('hex')
let row=0
try {
  const [file,out]=process.argv.slice(2)
  const map=JSON.parse(readFileSync(file,'utf8'))
  assert.ok(Array.isArray(map)&&map.length && map.length<=500)
  const root=join(dirname(realpathSync(file)),'files')
  assert.ok(!lstatSync(root).isSymbolicLink())
  const items=new Set(), names=new Set(), refs=new Set()
  const script=["BEGIN; SET LOCAL lock_timeout='5s';",
    "DO $$ BEGIN IF current_setting('mi.import_scope',true) IS DISTINCT FROM 'isolated' THEN RAISE EXCEPTION 'isolated target required'; END IF; END $$;",
    "LOCK TABLE public.items, mi_local.item_photos IN SHARE ROW EXCLUSIVE MODE;",
    "CREATE TEMP TABLE incoming_photo (id bigint PRIMARY KEY, household bigint, jpg bytea) ON COMMIT DROP;"]
  for(const r of map){
    row++
    for(const k of ['item','household']) assert.ok(typeof r[k]==='string'&&/^[1-9]\d{0,18}$/.test(r[k])&&BigInt(r[k])<2n**63n)
    assert.ok(r.approved===true && typeof r.ref==='string' && r.ref.trim() && typeof r.file==='string' && /^[a-z0-9_-]{1,96}\.(jpg|png|jpeg)$/i.test(r.file))
    assert.ok(!items.has(r.item)&&!names.has(r.file.toLowerCase())&&!refs.has(r.ref))
    items.add(r.item);names.add(r.file.toLowerCase());refs.add(r.ref)
    const path=join(root,r.file),st=lstatSync(path)
    assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size===r.bytes&&st.size<=2097152&&realpathSync(path)===resolve(path))
    const b=readFileSync(path)
    assert.equal(digest(b),r.sha256)
    const decoder=sharp(b,{limitInputPixels:16000000,failOn:'warning'})
    const meta=await decoder.metadata()
    assert.equal(meta.format,/\.png$/i.test(r.file)?'png':'jpeg')
    const jpg=await decoder.rotate().flatten({background:'#fff8ed'}).resize(960,960,{fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer()
    assert.ok(jpg.length<=1048576)
    script.push("INSERT INTO pg_temp.incoming_photo VALUES ("+r.item+","+r.household+",decode('"+jpg.toString('hex')+"','hex'));")
  }
  assert.equal(readdirSync(root).length,names.size)
  script.push("DO $$ BEGIN IF EXISTS (SELECT FROM pg_temp.incoming_photo p LEFT JOIN public.items i ON i.id=p.id AND i.household_id=p.household LEFT JOIN mi_local.item_photos f ON f.item_id=p.id WHERE i.id IS NULL OR (f.item_id IS NOT NULL AND f.image<>p.jpg)) THEN RAISE EXCEPTION 'file mapping mismatch'; END IF; END $$;",
    "INSERT INTO mi_local.item_photos(item_id,image) SELECT id,jpg FROM pg_temp.incoming_photo ON CONFLICT DO NOTHING;",
    "COMMIT;")
  writeFileSync(out,script.join('\n')+'\n',{flag:'wx',mode:0o600})
  console.log(JSON.stringify({files:row,verified:true,manifest:digest(readFileSync(file))}))
}catch{ console.error('REFUSED attachment validation or output row='+row);process.exitCode=1 }
