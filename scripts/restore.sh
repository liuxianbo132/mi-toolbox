#!/usr/bin/env bash
# family-test 恢复：先比对 dump 摘要，再按【该备份自己的清单】复核计数与合成记录指纹。
# 不读工作树当前 watch 文件；任何不匹配只记失败并退出非零，最近成功指针不动。
# 用法: restore.sh [dump-file]；可用 MI_FT_RESTORE_POINTER 指向独立试验指针。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

dump="${1:-}"
if [ -z "$dump" ]; then
  [ -f "$FT_STATE_DIR/backup-latest.txt" ] || { echo "RESTORE FAIL: no backup-latest.txt" >&2; exit 2; }
  dump="$(cat "$FT_STATE_DIR/backup-latest.txt")/db.dump"
fi
[ -f "$dump" ] || { echo "RESTORE FAIL: dump not found: $dump" >&2; exit 2; }

backup_dir="$(dirname "$dump")"
manifest="${MI_FT_MANIFEST:-$backup_dir/manifest.txt}"
[ -f "$manifest" ] || { echo "RESTORE FAIL: manifest missing: $manifest" >&2; exit 2; }
manifest_dir="$(dirname "$manifest")"
manifest_get() { grep "^$1=" "$manifest" | head -1 | cut -d= -f2-; }
expected_sha="$(manifest_get expected_dump_sha256)"
record_id="$(manifest_get record_id)"
record_fp="$(manifest_get record_fingerprint)"
counts_name="$(manifest_get counts_file)"
[ -n "$expected_sha" ] && [ -n "$record_id" ] && [ -n "$record_fp" ] && [ -n "$counts_name" ] || {
  echo "RESTORE FAIL: manifest incomplete" >&2; exit 2; }
case "$record_id" in ''|*[!0-9]*) echo "RESTORE FAIL: invalid record_id in manifest" >&2; exit 2 ;; esac
baseline="$manifest_dir/$counts_name"
[ -f "$baseline" ] || { echo "RESTORE FAIL: manifest counts missing: $baseline" >&2; exit 2; }

stamp="$(ft_stamp)"
run_dir="$(ft_run_dir restore)"
pointer="${MI_FT_RESTORE_POINTER:-$FT_STATE_DIR/restore-latest.txt}"
actual_sha="$(sha256sum < "$dump" | cut -d' ' -f1)"

fail() {
  local reason="$1" detail="${2:-}"
  {
    echo "restore: FAIL"
    echo "reason=$reason"
    echo "detail=$detail"
    echo "timestamp_utc=$stamp"
    echo "run_dir=$run_dir"
    echo "source_dump=$dump"
    echo "expected_sha256=$expected_sha"
    echo "actual_sha256=$actual_sha"
    echo "manifest_record_id=$record_id"
    echo "success_pointer_unchanged=$pointer"
  } > "$run_dir/restore.txt"
  ft_log "restore FAIL reason=$reason"
  echo "RESTORE FAIL: $reason $detail; no OK; success pointer unchanged" >&2
  exit 1
}

# 1) 摘要优先：不匹配立刻失败，不做恢复、不改指针
[ "$actual_sha" = "$expected_sha" ] || fail "digest_mismatch" "actual=$actual_sha expected=$expected_sha"

# 2) 恢复到全新独立卷，按该备份自己的清单复核
if ! probe="$(ft_restore_probe "$dump" "restore-$stamp" "$run_dir/counts.txt")"; then
  fail "restore_probe_failed" "pg_restore into fresh volume failed"
fi
container="$(printf '%s\n' "$probe" | sed -n 's/^probe_container=//p')"
volume="$(printf '%s\n' "$probe" | sed -n 's/^probe_volume=//p')"
diff -q "$baseline" "$run_dir/counts.txt" >/dev/null 2>&1 || fail "count_mismatch" "baseline=$baseline"

# 3) 同一条合成记录：ID 与指纹都来自备份自己的清单，不读 watch 文件
actual_fp="$(ft_synth_fingerprint "$container" "$record_id" || true)"
[ -n "$actual_fp" ] || fail "record_missing" "record_id=$record_id not found in restored snapshot"
[ "$actual_fp" = "$record_fp" ] || fail "record_fingerprint_mismatch" "actual=$actual_fp expected=$record_fp"

# 全部通过才写 OK 与成功指针
{
  echo "restore: OK"
  echo "timestamp_utc=$stamp"
  echo "run_dir=$run_dir"
  echo "source_dump=$dump"
  echo "source_sha256=$actual_sha"
  echo "manifest=$manifest"
  echo "baseline_counts=$baseline"
  echo "target_volume=$volume (new independent volume; live project pgdata untouched)"
  echo "target_container=$container"
  echo "manifest_record_id=$record_id"
  echo "actual_record_fingerprint=$actual_fp"
  echo "same_record_check=PASS"
  echo "count_match=PASS"
  echo "digest_check=PASS"
  echo "head=$(ft_git_head)"
} > "$run_dir/restore.txt"
printf '%s\n' "$run_dir" > "$pointer"
cp "$run_dir/counts.txt" "$FT_EVIDENCE_DIR/restore-counts.txt"
ft_log "restore OK volume=$volume record=$record_id counts=PASS digest=PASS"
echo "restore OK into new volume: $volume"
echo "record_id=$record_id count_match=PASS digest=PASS run_dir=$run_dir"
