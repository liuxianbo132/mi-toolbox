// Private, operator-approved input only. No network. Raw OpenIDs are not emitted.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHmac} from 'node:crypto'
import assert from 'node:assert/strict'
let row=0
try{
  const [file,out]=process.argv.slice(2)
  const {appId,approvedMappings}=JSON.parse(readFileSync(file,'utf8'))
  const key=process.env.MI_WECHAT_IDENTITY_HMAC_KEY
  assert.ok(/^[a-f0-9]{64}$/i.test(key)&&/^wx[a-f0-9]{16}$/i.test(appId)&&appId===process.env.MI_WECHAT_APP_ID)
  assert.ok(Array.isArray(approvedMappings)&&approvedMappings.length)
  const users=new Set(),keys=new Set()
  const plan=["BEGIN; SET LOCAL lock_timeout='5s';",
    "DO $$ BEGIN IF current_setting('mi.identity_scope',true) IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'approval required'; END IF; END $$;",
    "LOCK TABLE mi_stage.wechat_identity,public.members IN SHARE ROW EXCLUSIVE MODE;",
    "CREATE TEMP TABLE incoming_identity (id text PRIMARY KEY, label text NOT NULL, digest text NOT NULL UNIQUE, existing boolean NOT NULL) ON COMMIT DROP;"]
  for(const m of approvedMappings){
    row++
    assert.ok(m.approved===true && typeof m.existing==='boolean' && typeof m.openId==='string' && /^[A-Za-z0-9_-]{8,128}$/.test(m.openId))
    assert.ok(typeof m.userId==='string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(m.userId)&&!/^mi-(local|stage)-/.test(m.userId))
    assert.ok(typeof m.name==='string'&&m.name.trim().length>0&&m.name.length<=40&&!/[\u0000-\u001f]/.test(m.name))
    const digest=createHmac('sha256',Buffer.from(key,'hex')).update(appId+'|'+m.openId).digest('hex')
    assert.ok(!users.has(m.userId)&&!keys.has(digest))
    users.add(m.userId);keys.add(digest)
    plan.push("INSERT INTO pg_temp.incoming_identity VALUES ('"+m.userId+"',convert_from(decode('"+Buffer.from(m.name).toString('hex')+"','hex'),'UTF8'),'"+digest+"',"+m.existing+");")
  }
  plan.push("DO $$ BEGIN IF EXISTS (SELECT FROM pg_temp.incoming_identity i WHERE i.existing <> EXISTS(SELECT FROM public.members m WHERE m.owner_id=i.id) OR EXISTS(SELECT FROM mi_stage.wechat_identity w WHERE (w.user_id=i.id OR w.identity_key=i.digest OR w.legacy_key=i.digest) AND (w.identity_key IS DISTINCT FROM i.digest OR w.user_id<>i.id OR w.display_name<>i.label))) THEN RAISE EXCEPTION 'identity conflict or membership mismatch'; END IF; END $$;",
    "INSERT INTO mi_stage.wechat_identity(user_id,display_name,identity_key) SELECT id,label,digest FROM pg_temp.incoming_identity ON CONFLICT (user_id) DO NOTHING;",
    "COMMIT;")
  writeFileSync(out,plan.join('\n')+'\n',{mode:0o600,flag:'wx'})
  console.log('Prepared approved identities count='+row)
}catch{console.error('REFUSED private configuration, mapping or output row='+row);process.exitCode=1}
