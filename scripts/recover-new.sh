#!/usr/bin/env bash
# Secondary stack only. Never switch routing, update credentials, or reuse a data volume.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
: "${MI_FT_RECOVERY_PROJECT:?set a new mi-recovered-... project}"
: "${MI_FT_RECOVERY_PORT:?set an unused loopback port}"
# 切流前置：必须提供“最新可信成员状态”的对账口径，否则恢复旧快照后无法证明撤权已补齐
: "${MI_FT_STRUCTURAL_DIGEST:?set MI_FT_STRUCTURAL_DIGEST: sha256 of sorted 'household_id|owner_id|role|household_owner_id' lines for active members, or cutover is refused}"
: "${MI_FT_ACTIVE_COUNT:?set MI_FT_ACTIVE_COUNT (active member count) or cutover is refused}"
: "${MI_FT_RUN_ID:?set MI_FT_RUN_ID (this restore run id, a-z0-9-, 8-64 chars) or cutover is refused}"
: "${MI_FT_BACKUP_SHA256:?set MI_FT_BACKUP_SHA256 (sha256 of the restored backup) or cutover is refused}"
ft_load_env
vol="${MI_FT_PROJECT}_pgdata"
if docker --context "$FT_CONTEXT" volume inspect "$vol" >/dev/null 2>&1 || [[ -n "$(docker --context "$FT_CONTEXT" ps -aq --filter "label=com.docker.compose.project=$MI_FT_PROJECT")" ]]; then
  echo 'REFUSE existing recovery resources' >&2; exit 2
fi
dir="$(cat "$FT_STATE_DIR/backup-encrypted-latest.txt")"
enc="$dir/db.dump.enc"
expected="$(sed -n 's/^expected_dump_sha256=//p' "$dir/manifest.txt")"
[[ "$expected" =~ ^[a-f0-9]{64}$ ]] || exit 2
bash "$FT_ROOT/scripts/restore-encrypted.sh" "$enc"
ft_compose up -d --no-build --pull never --wait db
id="$(ft_service_id db)"
actual="$(docker --context "$FT_CONTEXT" inspect "$id" --format '{{range .Mounts}}{{.Name}}{{end}}')"
[[ "$actual" == "$vol" ]] || { echo 'REFUSE unexpected mount' >&2; exit 2; }
ft_compose exec -T db psql -Xq -v ON_ERROR_STOP=1 -U mi_admin -d mi_toolbox <<'SQL'
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE mi_local_rest LOGIN NOINHERIT;
GRANT authenticated,anon TO mi_local_rest;
CREATE ROLE mi_local_job LOGIN NOINHERIT;
CREATE ROLE mi_local_wechat LOGIN NOINHERIT;
COMMIT;
SQL
node "$FT_ROOT/scripts/family-test-crypto.mjs" decrypt "$FT_STATE_DIR/backup.key" "$enc" --stdout "$expected" |
  ft_compose exec -T db pg_restore --single-transaction --exit-on-error -U mi_admin -d mi_toolbox
counts="$FT_EVIDENCE_DIR/$MI_FT_PROJECT-counts.txt"
ft_probe_counts "$id" "$counts"
diff -q "$counts" "$dir/counts-from-backup.txt"
ft_compose up -d --no-build --pull never --wait --wait-timeout 180
bash "$FT_ROOT/scripts/healthcheck.sh"

# 切流前加固：旧快照会复活快照之前的邀请码与成员访问状态，恢复后必须执行并复核。
# 先跑一次 init 应用快照之后新增的迁移（幂等），再执行加固检查。
# 恢复包可能比快照新：允许用独立的候选镜像执行 init 补迁移，未指定时沿用运行时镜像
if [ -n "${MI_FT_RECOVERY_IMAGE:-}" ]; then
  MI_FT_API_IMAGE="$MI_FT_RECOVERY_IMAGE" ft_compose run --rm --no-deps --pull never init
else
  ft_compose run --rm --no-deps --pull never init
fi
hardening="$FT_EVIDENCE_DIR/$MI_FT_PROJECT-hardening.txt"
ft_compose exec -T db psql -Xq -U mi_admin -d mi_toolbox \
  --set structural_digest="$MI_FT_STRUCTURAL_DIGEST" --set active_count="$MI_FT_ACTIVE_COUNT" \
  --set run_id="$MI_FT_RUN_ID" --set target="$MI_FT_PROJECT" --set backup_sha256="$MI_FT_BACKUP_SHA256" -f - \
  < "$FT_ROOT/sql/drills/2026-12-13-restore-hardening.sql" | tee "$hardening"
if grep -q 'FAIL' "$hardening"; then
  echo 'REFUSE cutover: hardening checks failed' >&2; exit 3
fi
for required in 'PASS reconciliation-provided' 'PASS invite-unique' 'PASS owners-present' 'PASS owners-single' 'PASS owners-consistent' 'PASS single-active-membership' 'PASS reconciliation-count' 'PASS reconciliation-structure' 'PASS revoked-sessions-table' 'PASS attestation-table' 'PASS run-context-provided' 'PASS run-bound-attestation' 'PASS run-record-present'; do
  grep -q "$required" "$hardening" || {
    echo "REFUSE cutover: missing check [$required]" >&2
    echo "Resume: node scripts/restore-probe.mjs --project $MI_FT_PROJECT --port $MI_FT_API_PORT --run-id $MI_FT_RUN_ID --backup-sha256 $MI_FT_BACKUP_SHA256 --token-file <old-token>" >&2
    echo "then re-run this hardening step; nothing is switched until all PASS lines exist." >&2
    exit 3
  }
done
ft_log "restore hardening OK evidence=$hardening"

ft_log "recovery API OK target=$MI_FT_PROJECT volume=$vol"
echo "Recovery stack verified on 127.0.0.1:$MI_FT_API_PORT. No traffic switched."
