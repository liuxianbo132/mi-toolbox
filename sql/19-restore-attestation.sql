-- 恢复后会话失效的“本轮”证明（2026-12-13 修订）
-- 背景：任何历史探针记录都不能证明本轮恢复有效；表必须绑定本轮 run_id、目标、备份摘要与会话指纹。
BEGIN;

CREATE TABLE IF NOT EXISTS mi_local.restore_attestation (
  run_id text PRIMARY KEY CHECK (run_id ~ '^[a-z0-9-]{8,64}$'),
  target text NOT NULL CHECK (length(btrim(target)) BETWEEN 1 AND 80),
  backup_sha256 text NOT NULL CHECK (backup_sha256 ~ '^[a-f0-9]{64}$'),
  session_fingerprint text NOT NULL CHECK (session_fingerprint ~ '^[a-f0-9]{64}$'),
  checked_at timestamptz NOT NULL DEFAULT now(),
  method text NOT NULL CHECK (length(btrim(method)) BETWEEN 4 AND 200),
  service_ready boolean NOT NULL,
  rejected_probe_count integer NOT NULL CHECK (rejected_probe_count >= 0)
);

REVOKE ALL ON mi_local.restore_attestation FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON mi_local.restore_attestation TO mi_local_job;

COMMIT;
