import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'
import { required, secret } from './settings.js'

const destination = new URL(required('MI_ADMIN_URL'))
const docker = destination.host === 'db:5432' && destination.pathname === '/mi_toolbox'
const native = destination.host === '127.0.0.1:45432' && destination.pathname === '/postgres'
if (destination.protocol !== 'postgres:' || destination.username !== 'mi_admin' || !(docker || native)) {
  throw new Error('Initialization is restricted to the project’s local development database')
}
const db = new pg.Client({ connectionString: destination.href })
const restPassword = secret('MI_REST_PASSWORD')
const jobsPassword = secret('MI_JOBS_PASSWORD')
const migrations = [
  '02-base-schema', '01-rpc-household', '03-m2-schema', '05-security-hardening',
  '06-soft-delete', '07-medication-safety', '08-medication-transactions',
  '09-household-stock-integrity', '10-membership-history', '11-stock-intake-transaction',
  '12-allergy-category',
]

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
    for (const [id, name] of [['mi-local-a', '本地测试家庭 A'], ['mi-local-b', '本地测试家庭 B']]) {
      await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id })])
      await db.query('SET LOCAL ROLE authenticated')
      await db.query('SELECT public.create_household($1)', [name])
      await db.query('RESET ROLE')
    }
  }
  // Passwords are hex-only and have already been validated.
  await db.query(`ALTER ROLE mi_local_rest PASSWORD '${restPassword}'; ALTER ROLE mi_local_job PASSWORD '${jobsPassword}';`)
  await db.query('COMMIT')
  console.log('Local database ready')
} catch (error) {
  await db.query('ROLLBACK')
  throw error
} finally {
  await db.end()
}
