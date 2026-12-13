#!/usr/bin/env bash
# family-test 备份：唯一目录；目录内保存预期 SHA-256、快照探针读到的合成记录指纹与计数。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

stamp="$(ft_stamp)"
out="$FT_STATE_DIR/backups/family-test-$stamp"
mkdir -p "$out"
dump="$out/db.dump"

ft_compose exec -T db pg_dump -Fc -U mi_admin -d mi_toolbox > "$dump"
[ -s "$dump" ] || { echo "BACKUP FAIL: empty dump; success pointer unchanged" >&2; exit 1; }
sha="$(sha256sum < "$dump" | cut -d' ' -f1)"

# 完整性验证 + 清单同源：把该 dump 恢复到全新探针卷，计数与记录指纹都从该快照读
if ! probe="$(ft_restore_probe "$dump" "$stamp" "$out/counts-from-backup.txt")"; then
  echo "BACKUP FAIL: dump integrity check failed; success pointer unchanged" >&2
  exit 1
fi
container="$(printf '%s\n' "$probe" | sed -n 's/^probe_container=//p')"
record_id="$(ft_latest_synth_id "$container")"
case "$record_id" in ''|*[!0-9]*) echo "BACKUP FAIL: no synthetic record in snapshot; success pointer unchanged" >&2; exit 1 ;; esac
fingerprint="$(ft_synth_fingerprint "$container" "$record_id")" || {
  echo "BACKUP FAIL: synthetic record fingerprint unavailable; success pointer unchanged" >&2; exit 1; }

# 清单写在备份目录内，restore 只认这份清单，不读工作树当前 watch 文件
{
  echo "manifest_version=1"
  echo "timestamp_utc=$stamp"
  echo "project=$MI_FT_PROJECT"
  echo "head=$(ft_git_head)"
  echo "image=$MI_FT_API_IMAGE"
  echo "environment=LOCAL-loopback-family-test (synthetic data)"
  echo "expected_dump_sha256=$sha"
  echo "dump_bytes=$(wc -c < "$dump")"
  echo "counts_file=counts-from-backup.txt"
  echo "record_id=$record_id"
  echo "record_fingerprint=$fingerprint"
  echo "record_fingerprint_method=sha256 of id|name read from backup snapshot probe"
  echo "integrity=PASS"
} > "$out/manifest.txt"

{
  echo "backup: OK"
  echo "timestamp_utc=$stamp"
  echo "dir=$out"
  echo "dump_sha256=$sha"
  echo "record_id=$record_id"
  echo "record_fingerprint=$fingerprint"
  echo "manifest=$out/manifest.txt"
  printf '%s\n' "$probe"
} >> "$FT_EVIDENCE_DIR/backup.txt"
printf '%s\n' "$out" > "$FT_STATE_DIR/backup-latest.txt"
ft_log "backup OK sha256=$sha dir=$out record_id=$record_id"
echo "backup OK: $dump"
echo "sha256=$sha record_id=$record_id fingerprint=$fingerprint"
cat "$out/counts-from-backup.txt"
