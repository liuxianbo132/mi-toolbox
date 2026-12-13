-- Only a digest of the signed JWT header + payload survives sign-out.
CREATE TABLE mi_local.revoked_sessions (
  fingerprint text PRIMARY KEY CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL
);
CREATE INDEX revoked_sessions_expiry ON mi_local.revoked_sessions (expires_at);
REVOKE ALL ON mi_local.revoked_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON mi_local.revoked_sessions TO mi_local_job;
