#!/usr/bin/env bash
# Secondary stack only. Never switch routing, update credentials, or reuse a data volume.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
: "${MI_FT_RECOVERY_PROJECT:?set a new mi-recovered-... project}"
: "${MI_FT_RECOVERY_PORT:?set an unused loopback port}"
# 切流前置：必须提供“最新可信成员状态”的对账口径，否则恢复旧快照后无法证明撤权已补齐
: "${MI_FT_STRUCTURAL_DIGEST:?set MI_FT_STRUCTURAL_DIGEST: sha256 of newline-joined jsonb_build_array(household_id, member_id, owner_id, role, household_owner_id)::text ordered by member_id for active members, or cutover is refused}"
: "${MI_FT_ACTIVE_COUNT:?set MI_FT_ACTIVE_COUNT (active member count) or cutover is refused}"
: "${MI_FT_RUN_ID:?set MI_FT_RUN_ID (this restore run id, a-z0-9-, 8-64 chars) or cutover is refused}"
: "${MI_FT_BACKUP_SHA256:?set MI_FT_BACKUP_SHA256 (sha256 of the restored backup) or cutover is refused}"
resume=0
if [[ "${1:-}" == "--resume" ]]; then
  resume=1
  shift
fi
(( $# == 0 )) || { echo 'REFUSE unexpected recovery arguments' >&2; exit 2; }
ft_load_env
[[ "$MI_FT_RUN_ID" =~ ^[a-z0-9-]{8,64}$ && "$MI_FT_BACKUP_SHA256" =~ ^[a-f0-9]{64}$ ]] || exit 2
[[ "$MI_FT_API_PORT" =~ ^[1-9][0-9]{0,4}$ && "$MI_FT_API_PORT" -le 65535 ]] || exit 2
run_dir="$FT_STATE_DIR/recovery-$MI_FT_RUN_ID"
enc="$run_dir/db.dump.enc"
probe() {
  MI_FT_CONTEXT="$FT_CONTEXT" MI_FT_STATE_DIR="$(ft_winpath "$FT_STATE_DIR")" node "$FT_ROOT/scripts/restore-probe.mjs" \
    --project "$MI_FT_PROJECT" --port "$MI_FT_API_PORT" \
    --run-id "$MI_FT_RUN_ID" --backup-sha256 "$MI_FT_BACKUP_SHA256" "$@"
}
verify_cipher() {
  local actual declared
  declared="$(sed -n 's/^encrypted_sha256=//p' "$run_dir/manifest.txt")"
  actual="$(sha256sum < "$enc" | cut -d' ' -f1)"
  [[ "$declared" == "$actual" && "$actual" == "$MI_FT_BACKUP_SHA256" ]] || {
    echo 'REFUSE ciphertext digest mismatch' >&2; exit 2
  }
}
vol="${MI_FT_PROJECT}_pgdata"
if (( resume == 1 )); then
  verify_cipher
  probe --check >/dev/null
  docker --context "$FT_CONTEXT" volume inspect "$vol" >/dev/null 2>&1 || {
    echo "REFUSE resume: recovery volume $vol does not exist" >&2; exit 2
  }
  db_id="$(ft_service_id db)"
  api_id="$(ft_service_id api)"
  [[ -n "$db_id" && -n "$api_id" ]] || {
    echo "REFUSE resume: recovery containers for $MI_FT_PROJECT are missing" >&2; exit 2
  }
  actual="$(docker --context "$FT_CONTEXT" inspect "$db_id" --format '{{range .Mounts}}{{.Name}}{{end}}')"
  [[ "$actual" == "$vol" ]] || { echo 'REFUSE unexpected mount' >&2; exit 2; }
  bash "$FT_ROOT/scripts/healthcheck.sh"
else
  if docker --context "$FT_CONTEXT" volume inspect "$vol" >/dev/null 2>&1 || [[ -n "$(docker --context "$FT_CONTEXT" ps -aq --filter "label=com.docker.compose.project=$MI_FT_PROJECT")" ]]; then
    echo 'REFUSE existing recovery resources' >&2; exit 2
  fi
  dir="$(cat "$FT_STATE_DIR/backup-encrypted-latest.txt")"
  # Claim once. Both the isolated check and restore consume this private snapshot.
  mkdir "$run_dir" || { echo 'REFUSE reused run id' >&2; exit 2; }
  for part in db.dump.enc manifest.txt counts-from-backup.txt; do
    cp "$dir/$part" "$run_dir/$part"
  done
  dir="$run_dir"
  verify_cipher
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
  verify_cipher
  node "$FT_ROOT/scripts/family-test-crypto.mjs" decrypt "$FT_STATE_DIR/backup.key" "$enc" --stdout "$expected" |
    ft_compose exec -T db pg_restore --single-transaction --exit-on-error -U mi_admin -d mi_toolbox
  verify_cipher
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
  # Publish the binding only after rotation commits. Incomplete runs stay isolated.
  binding_json="$(probe --bind)"
  ft_compose exec -T db psql -Xq -v ON_ERROR_STOP=1 -U mi_admin -d mi_toolbox <<'SQL'
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.households LOOP
    PERFORM public.rotate_invite_code(r.id);
  END LOOP;
END $$;
SQL
  (set -C; printf '%s\n' "$binding_json" > "$run_dir/binding.json")
fi
if [ -n "${MI_FT_OLD_TOKEN_FILE:-}" ]; then
  probe --token-file "$MI_FT_OLD_TOKEN_FILE"
fi
verified="$(probe --check)"
read -r binding started db_id <<< "$verified"
[[ "$binding" =~ ^[a-f0-9]{64}$ && "$started" =~ ^[0-9]{10}$ && "$db_id" =~ ^[a-f0-9]{64}$ ]] || exit 2
hardening="$FT_EVIDENCE_DIR/$MI_FT_PROJECT-hardening.txt"
docker --context "$FT_CONTEXT" exec -i "$db_id" psql -Xq -v ON_ERROR_STOP=1 -U mi_admin -d mi_toolbox \
  --set binding="$binding" --set started="$started" \
  --set structural_digest="$MI_FT_STRUCTURAL_DIGEST" --set active_count="$MI_FT_ACTIVE_COUNT" \
  --set run_id="$MI_FT_RUN_ID" --set target="$MI_FT_PROJECT" --set backup_sha256="$MI_FT_BACKUP_SHA256" -f - \
  < "$FT_ROOT/sql/drills/2026-12-13-restore-hardening.sql" | tee "$hardening"
print_resume_hint() {
  echo "Resume steps (no data overwritten):" >&2
  echo "  1) MI_FT_STATE_DIR=\"$FT_STATE_DIR\" MI_FT_CONTEXT=$FT_CONTEXT node scripts/restore-probe.mjs --project $MI_FT_PROJECT --port $MI_FT_API_PORT --run-id $MI_FT_RUN_ID --backup-sha256 $MI_FT_BACKUP_SHA256 --token-file <old-token-file>" >&2
  echo "  2) MI_FT_RECOVERY_PROJECT=$MI_FT_PROJECT MI_FT_RECOVERY_PORT=$MI_FT_API_PORT MI_FT_STRUCTURAL_DIGEST=... MI_FT_ACTIVE_COUNT=... MI_FT_RUN_ID=$MI_FT_RUN_ID MI_FT_BACKUP_SHA256=$MI_FT_BACKUP_SHA256 bash scripts/ops.sh recover-new --resume" >&2
  echo "Nothing is switched until all 13 PASS lines exist." >&2
}
if grep -q 'FAIL' "$hardening"; then
  echo 'REFUSE cutover: hardening checks failed' >&2
  print_resume_hint
  exit 3
fi
for required in 'PASS reconciliation-provided' 'PASS invite-unique' 'PASS owners-present' 'PASS owners-single' 'PASS owners-consistent' 'PASS single-active-membership' 'PASS reconciliation-count' 'PASS reconciliation-structure' 'PASS revoked-sessions-table' 'PASS attestation-table' 'PASS run-context-provided' 'PASS run-bound-attestation' 'PASS run-record-present'; do
  grep -q "$required" "$hardening" || {
    echo "REFUSE cutover: missing check [$required]" >&2
    print_resume_hint
    exit 3
  }
done
ft_log "restore hardening OK evidence=$hardening"

ft_log "recovery API OK target=$MI_FT_PROJECT volume=$vol"
echo "Recovery stack verified on 127.0.0.1:$MI_FT_API_PORT. No traffic switched."
