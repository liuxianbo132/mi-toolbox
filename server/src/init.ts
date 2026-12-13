import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'
import { required, secret } from './settings.js'
import { identityKey, staging, stagingIdentities, syntheticOpenId } from './staging-auth.js'

const destination = new URL(required('MI_ADMIN_URL'))
const docker = destination.host === 'db:5432' && destination.pathname === '/mi_toolbox'
const native = destination.host === '127.0.0.1:45432' && destination.pathname === '/postgres'
const stagingDb = destination.host === 'db:5432' && destination.pathname === '/mi_toolbox_staging_local'
if (destination.protocol !== 'postgres:' || destination.username !== 'mi_admin' || !(staging ? stagingDb : docker || native)) {
  throw new Error('Initialization is restricted to the project’s local development database')
}
const db = new pg.Client({ connectionString: destination.href })
const restPassword = secret('MI_REST_PASSWORD')
const jobsPassword = secret('MI_JOBS_PASSWORD')
const identityPassword = staging ? secret('MI_IDENTITY_PASSWORD') : null
// 迁移登记表是唯一来源：sql/migrations.json。打包脚本读同一份文件，
// 任何 sql/NN-*.sql 未登记（也不在 excluded 里说明理由）都必须阻断启动。
const sqlDir = process.env.MI_SQL_DIR || '../sql'
const manifest = JSON.parse(await readFile(resolve(sqlDir, 'migrations.json'), 'utf8')) as {
  base: string[]; late: string[]; excluded: Record<string, string>; drift?: Record<string, string>
}
const registered = new Set([...manifest.base, ...manifest.late, ...Object.keys(manifest.excluded)])
const files = (await readdir(sqlDir)).filter((name) => /^\d\d-.*\.sql$/.test(name))
const unregistered = files.filter((name) => !registered.has(name.replace(/\.sql$/, '')))
if (unregistered.length) {
  throw new Error('Unregistered SQL migration(s) in ' + sqlDir + ': ' + unregistered.join(', '))
}
const migrations = manifest.base

await db.connect()
try {
  await db.query('BEGIN')
  await db.query('SELECT pg_advisory_xact_lock(39821)')
  const { rows: [state] } = await db.query(
    "SELECT to_regclass('mi_local.initialized') IS NOT NULL AS initialized",
  )
  if (!state.initialized) {
    await db.query(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE ROLE mi_local_rest LOGIN NOINHERIT;
      CREATE ROLE mi_local_job LOGIN NOINHERIT;
      GRANT anon, authenticated TO mi_local_rest;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
        SELECT NULLIF(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '');
      $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
      SET LOCAL check_function_bodies TO off;
    `)
    for (const name of migrations) {
      const source = await readFile(resolve(process.env.MI_SQL_DIR || '../sql', name + '.sql'), 'utf8')
      // The repository migrations may have top-level transaction wrappers.
      await db.query(source.replace(/^(?:BEGIN|COMMIT);\r?$/gm, ''))
    }
    await db.query(`
      REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
      REVOKE REFERENCES, TRIGGER, TRUNCATE ON ALL TABLES IN SCHEMA public FROM authenticated;
      CREATE SCHEMA mi_local;
      CREATE FUNCTION mi_local.mark_missed() RETURNS void
        LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
          UPDATE public.medication_doses d
          SET status = 'missed'
          FROM public.medication_plans p
          WHERE d.plan_id = p.id AND d.status = 'pending'
            AND d.scheduled_at + (p.miss_threshold_minutes * interval '1 minute') < now();
        $$;
      REVOKE ALL ON FUNCTION mi_local.mark_missed() FROM PUBLIC;
      GRANT USAGE ON SCHEMA mi_local TO mi_local_job;
      GRANT EXECUTE ON FUNCTION mi_local.mark_missed() TO mi_local_job;
      CREATE TABLE mi_local.initialized (version integer PRIMARY KEY);
      INSERT INTO mi_local.initialized VALUES (1);
    `)
    if (staging) {
      await db.query(`
        REVOKE ALL ON DATABASE mi_toolbox_staging_local FROM PUBLIC;
        CREATE ROLE mi_stage_identity LOGIN NOINHERIT;
        GRANT CONNECT ON DATABASE mi_toolbox_staging_local TO mi_stage_identity, mi_local_rest, mi_local_job;
        CREATE SCHEMA mi_stage;
        CREATE TABLE mi_stage.identity (
          identity_key text PRIMARY KEY, user_id text UNIQUE NOT NULL, display_name text NOT NULL
        );
        GRANT USAGE ON SCHEMA mi_stage TO mi_stage_identity;
        GRANT SELECT ON mi_stage.identity TO mi_stage_identity;
        CREATE FUNCTION mi_stage.check_claims() RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
        DECLARE
          claims jsonb := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb;
          now_epoch bigint := floor(extract(epoch FROM statement_timestamp()))::bigint;
        BEGIN
          IF current_user <> 'authenticated' OR coalesce(
            claims ->> 'role' = 'authenticated' AND
            claims ->> 'iss' = 'urn:mi-toolbox:staging-local' AND
            claims ->> 'aud' = 'mi-toolbox-staging-local' AND
            jsonb_typeof(claims -> 'sub') = 'string' AND claims ->> 'sub' IN ('mi-stage-a', 'mi-stage-b') AND
            jsonb_typeof(claims -> 'iat') = 'number' AND (claims ->> 'iat') ~ '^[1-9][0-9]{0,14}$' AND
            jsonb_typeof(claims -> 'exp') = 'number' AND (claims ->> 'exp') ~ '^[1-9][0-9]{0,14}$'
          , false) IS NOT TRUE THEN
            RAISE SQLSTATE 'PT401' USING MESSAGE = 'Invalid staging identity';
          END IF;
          IF (claims ->> 'iat')::bigint > now_epoch OR (claims ->> 'exp')::bigint <= now_epoch OR
             (claims ->> 'exp')::bigint - (claims ->> 'iat')::bigint > 43200 THEN
            RAISE SQLSTATE 'PT401' USING MESSAGE = 'Invalid staging identity time';
          END IF;
        END $$;
        REVOKE ALL ON FUNCTION mi_stage.check_claims() FROM PUBLIC;
        GRANT USAGE ON SCHEMA mi_stage TO anon, authenticated;
        GRANT EXECUTE ON FUNCTION mi_stage.check_claims() TO anon, authenticated;
      `)
      for (const { account, id, name } of stagingIdentities) {
        await db.query('INSERT INTO mi_stage.identity VALUES ($1,$2,$3)', [identityKey(syntheticOpenId(account)), id, name])
      }
    }
    const families = process.env.MI_SKIP_TEST_SEED === '1' ? [] : staging
      ? stagingIdentities.map(({ id, name }) => [id, `STAGING-LOCAL ${name}`])
      : [['mi-local-a', '本地测试家庭 A'], ['mi-local-b', '本地测试家庭 B']]
    for (const [id, name] of families) {
      await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id })])
      await db.query('SET LOCAL ROLE authenticated')
      await db.query('SELECT public.create_household($1)', [name])
      await db.query('RESET ROLE')
    }
  }
  if (!staging) {
    const wechatPassword = process.env.MI_WECHAT_DB_PASSWORD ? secret('MI_WECHAT_DB_PASSWORD') : undefined
    const { rowCount: wechatMigrationCount } = await db.query('SELECT 1 FROM mi_local.initialized WHERE version = 14')
    if (!wechatMigrationCount) {
      await db.query(await readFile(resolve(sqlDir, '14-wechat-identity.sql'), 'utf8'))
      await db.query('INSERT INTO mi_local.initialized VALUES (14)')
    }
    if (wechatPassword) await db.query(`ALTER ROLE mi_local_wechat PASSWORD '${wechatPassword}'`)
  }
  // 14 有独立的条件（staging 下不安装微信身份表），其余后置迁移按登记表顺序执行；
  // 每条都用 mi_local.initialized 记版本，重复执行为幂等空转。
  for (const name of manifest.late) {
    if (name === '14-wechat-identity') continue
    const version = Number.parseInt(name, 10)
    if (!Number.isInteger(version)) throw new Error('Invalid migration name in manifest: ' + name)
    if ((await db.query('SELECT 1 FROM mi_local.initialized WHERE version = $1', [version])).rowCount) continue
    // 版本行缺失但对象已存在 = 结构漂移（手工补过 SQL、或半执行）。单凭一个标志对象无法证明
    // 定义、策略、函数与授权都完整，因此不做自动认领，直接拒绝并回滚，要求从备份恢复或离线修复。
    const marker = manifest.drift?.[name]
    const drifted = marker ? (await db.query('SELECT (' + marker + ') AS ok')).rows[0].ok === true : false
    if (drifted) {
      throw new Error('Structure drift: migration ' + version + ' (' + name + ') has objects but no version row; '
        + 'automatic adoption is disabled. Restore this database from a verified backup, or reconcile the migration offline '
        + 'against full definitions, policies, functions and grants before retrying.')
    }
    // 迁移文件自带 BEGIN/COMMIT：直接执行会提交外层事务，必须剥离后并入同一个事务
    const raw = await readFile(resolve(sqlDir, name + '.sql'), 'utf8')
    const body = raw.split(String.fromCharCode(10)).filter((line) => { const t = line.trim(); return t !== 'BEGIN;' && t !== 'COMMIT;' }).join(String.fromCharCode(10))
    await db.query(body)
    await db.query('INSERT INTO mi_local.initialized VALUES ($1)', [version])
  }
  // Passwords are hex-only and have already been validated.
  await db.query(`ALTER ROLE mi_local_rest PASSWORD '${restPassword}'; ALTER ROLE mi_local_job PASSWORD '${jobsPassword}';`)
  if (identityPassword) await db.query(`ALTER ROLE mi_stage_identity PASSWORD '${identityPassword}'`)
  await db.query('COMMIT')
  console.log('Local database ready')
} catch (error) {
  await db.query('ROLLBACK')
  throw error
} finally {
  await db.end()
}
