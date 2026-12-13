#!/usr/bin/env bash
# family-test 加密恢复：密文摘要 → 管道探针（内存解密 + GCM 认证 + 摘要核对 → 独立 pg_restore）
# → 计数/物品指纹/身份指纹/角色 全部核对后，才由外层原子更新最终成功指针。
# 不生成任何明文文件；不调用明文内层（restore.sh 仅供明文备份路径，其指针独立不受影响）。
# 用法: restore-encrypted.sh [dump-file]；可用 MI_FT_RESTORE_POINTER 覆盖最终指针位置（独立试验）。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

enc="${1:-}"
if [ -z "$enc" ]; then
  [ -f "$FT_STATE_DIR/backup-encrypted-latest.txt" ] || { echo "ENCRYPTED RESTORE FAIL: no pointer" >&2; exit 2; }
  enc="$(cat "$FT_STATE_DIR/backup-encrypted-latest.txt")/db.dump.enc"
fi
[ -f "$enc" ] || { echo "ENCRYPTED RESTORE FAIL: ciphertext not found" >&2; exit 2; }
dir="$(dirname "$enc")"
manifest="$dir/manifest.txt"
[ -f "$manifest" ] || { echo "ENCRYPTED RESTORE FAIL: manifest missing" >&2; exit 2; }
manifest_get() { grep "^$1=" "$manifest" | head -1 | cut -d= -f2-; }
cipher="$(manifest_get cipher)"
expected_enc="$(manifest_get encrypted_sha256)"
expected_plain="$(manifest_get expected_dump_sha256)"
counts_name="$(manifest_get counts_file)"
record_id="$(manifest_get record_id)"
record_fp="$(manifest_get record_fingerprint)"
identity_fp="$(manifest_get identity_rows_sha256)"
[ "$cipher" = "aes-256-gcm" ] && [ -n "$expected_enc" ] && [ -n "$expected_plain" ] \
  && [ -n "$counts_name" ] && [ -n "$record_id" ] && [ -n "$record_fp" ] && [ -n "$identity_fp" ] || {
  echo "ENCRYPTED RESTORE FAIL: manifest incomplete" >&2; exit 2; }
case "$record_id" in ''|*[!0-9]*) echo "ENCRYPTED RESTORE FAIL: invalid record_id in manifest" >&2; exit 2 ;; esac
[[ "$counts_name" == counts-from-backup.txt ]] || exit 2
baseline="$dir/$counts_name"
[ "$counts_name" = counts-from-backup.txt ] && [ -s "$baseline" ] || { echo "ENCRYPTED RESTORE FAIL: manifest counts missing" >&2; exit 2; }

stamp="$(ft_stamp)"
run_dir="$(ft_run_dir restore-enc)"
pointer="${MI_FT_RESTORE_POINTER:-$FT_STATE_DIR/restore-encrypted-latest.txt}"
keyfile="$FT_STATE_DIR/backup.key"
actual_enc="$(sha256sum < "$enc" | cut -d' ' -f1)"

fail() {
  local reason="$1" detail="${2:-}"
  {
    echo "restore-encrypted: FAIL"
    echo "reason=$reason"
    echo "detail=$detail"
    echo "timestamp_utc=$stamp"
    echo "run_dir=$run_dir"
    echo "ciphertext=$enc"
    echo "expected_cipher_sha256=$expected_enc"
    echo "actual_cipher_sha256=$actual_enc"
    echo "manifest_record_id=$record_id"
    echo "success_pointer_unchanged=$pointer"
  } > "$run_dir/restore.txt"
  ft_log "encrypted restore FAIL reason=$reason"
  echo "ENCRYPTED RESTORE FAIL: $reason $detail; no OK; final pointer untouched" >&2
  exit 1
}

# 1) 密文摘要优先
[ "$actual_enc" = "$expected_enc" ] || fail "cipher_digest_mismatch" "actual=$actual_enc expected=$expected_enc"
[ -f "$keyfile" ] || fail "key_missing" "key file not available"

# 2) 管道探针：内存解密（GCM 认证 + 摘要核对）→ 独立 pg_restore；全程无明文文件
if ! probe="$(ft_probe_pipe "restore-$stamp" "$run_dir/counts.txt" "$keyfile" "$enc" "$expected_plain")"; then
  fail "probe_failed" "wrong key, digest mismatch or pg_restore failure; no plaintext written"
fi
container="$(printf '%s\n' "$probe" | sed -n 's/^probe_container=//p')"
volume="$(printf '%s\n' "$probe" | sed -n 's/^probe_volume=//p')"

# 3) 计数与物品指纹（该备份自己的清单）
diff -q "$baseline" "$run_dir/counts.txt" >/dev/null 2>&1 || fail "count_mismatch" "baseline=$baseline"
if [[ "$(manifest_get record_fingerprint_method)" == 'item-jsonb-v2' ]]; then
  actual_fp="$(docker --context "$FT_CONTEXT" exec "$container" psql -XAtq -U mi_admin -d mi_toolbox -c "SELECT encode(sha256(convert_to(coalesce((SELECT to_jsonb(t)::text FROM public.items t WHERE id=$record_id),'EMPTY'),'UTF8')),'hex')")"
else
item_row="$(docker --context "$FT_CONTEXT" exec "$container" psql -U mi_admin -d mi_toolbox -At -F '|' \
  -c "SELECT id, name FROM public.items WHERE id = $record_id;")"
actual_fp="$(printf '%s\n' "$item_row" | sha256sum | cut -d' ' -f1)"
fi
[ "$actual_fp" = "$record_fp" ] || fail "record_fingerprint_mismatch" "actual=$actual_fp expected=$record_fp"

# 4) 身份指纹（已批准合成身份行）
id_rows="$(docker --context "$FT_CONTEXT" exec "$container" psql -U mi_admin -d mi_toolbox -At -F '|' \
  -c "SELECT identity_key, coalesce(legacy_key,'-'), user_id, display_name FROM mi_stage.wechat_identity ORDER BY identity_key, user_id;")"
actual_id_fp="$(printf '%s\n' "$id_rows" | sha256sum | cut -d' ' -f1)"
[ "$actual_id_fp" = "$identity_fp" ] || fail "identity_fingerprint_mismatch" "actual=$actual_id_fp expected=$identity_fp"

# 5) 权限实测（不只数角色）：实际 bind 执行在 RESET ROLE 之前以 mi_local_wechat 身份完成
roles="$(docker --context "$FT_CONTEXT" exec "$container" psql -U mi_admin -d mi_toolbox -At -c   "SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','mi_local_rest','mi_local_job','mi_local_wechat') ORDER BY rolname;")"
[ "$(printf '%s
' "$roles" | grep -c .)" -eq 6 ] || fail "roles_missing" "restored roles: $roles"
perm_sql="BEGIN; SET ROLE mi_local_wechat;
DO \$\$ BEGIN
  IF NOT has_function_privilege('mi_local_wechat', 'mi_stage.bind_wechat_identity(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mi_local_wechat missing bind execute';
  END IF;
  BEGIN
    PERFORM 1 FROM mi_stage.wechat_identity LIMIT 1;
    RAISE EXCEPTION 'mi_local_wechat has direct identity read';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO mi_stage.wechat_identity (identity_key, user_id, display_name) VALUES (repeat('a',64), 'probe-x', 'probe-x');
    RAISE EXCEPTION 'mi_local_wechat has direct identity write';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END \$\$;
SELECT 'bind_execute=ok' WHERE (SELECT count(*) >= 0 FROM mi_stage.bind_wechat_identity(repeat('a',64), repeat('b',64)));
ROLLBACK;
DO \$\$ BEGIN
  IF has_function_privilege('public', 'mi_stage.bind_wechat_identity(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'public has bind execute';
  END IF;
  IF has_table_privilege('public', 'mi_stage.wechat_identity', 'SELECT') THEN
    RAISE EXCEPTION 'public has identity read';
  END IF;
END \$\$;
SELECT 'role_permissions=PASS';"
perm_out="$(docker --context "$FT_CONTEXT" exec "$container" psql -U mi_admin -d mi_toolbox -v ON_ERROR_STOP=1 -At -c "$perm_sql" 2>&1)"   || fail "role_permission_fail" "$perm_out"
printf '%s
' "$perm_out" | grep -q 'role_permissions=PASS' || fail "role_permission_fail" "$perm_out"
printf '%s
' "$perm_out" | grep -q 'bind_execute=ok' || fail "role_permission_fail" "bind execute not exercised as mi_local_wechat: $perm_out"

# 6) 验证记录先落盘（只记 verification PASS，不含 OK；OK 只能在最终指针提交成功后出现）
{
  echo "restore-encrypted: verification PASS"
  echo "timestamp_utc=$stamp"
  echo "run_dir=$run_dir"
  echo "ciphertext=$enc"
  echo "cipher_sha256=$actual_enc"
  echo "manifest=$manifest"
  echo "baseline_counts=$baseline"
  echo "target_volume=$volume (new independent volume; live project pgdata untouched)"
  echo "target_container=$container"
  echo "manifest_record_id=$record_id"
  echo "manifest_identity_sha256=$identity_fp"
  echo "roles_check=PASS"
  echo "role_permission_check=PASS (mi_local_wechat: bind execute only; PUBLIC: none)"
  echo "record_fingerprint_check=PASS"
  echo "identity_fingerprint_check=PASS"
  echo "count_match=PASS"
  echo "digest_check=PASS"
  echo "plaintext_files=none"
  echo "head=$(ft_git_head)"
} > "$run_dir/restore.txt"
# 必要证据在指针提交前完成（counts 副本、运行日志）
cp "$run_dir/counts.txt" "$FT_EVIDENCE_DIR/restore-encrypted-counts.txt"
ft_log "encrypted restore verification PASS run_dir=$run_dir"

# 7) 最终指针提交：拒绝目录目标；临时文件与指针同目录保证原子 rename；失败不声称成功
before_ptr="$(cat "$pointer" 2>/dev/null || echo NONE)"
if [ -d "$pointer" ]; then
  printf '%s
' "pointer_commit=FAILED (target is a directory)" >> "$run_dir/restore.txt"
  echo "ENCRYPTED RESTORE FAIL: pointer target is a directory; verification passed but success not published" >&2
  exit 1
fi
ptr_dir="$(dirname "$pointer")"
ptr_tmp="$ptr_dir/.ptr.tmp.$$"
printf '%s
' "$run_dir" > "$ptr_tmp"
if ! mv -f "$ptr_tmp" "$pointer"; then
  echo "retained pointer draft" >&2
  printf '%s
' "pointer_commit=FAILED (rename failed)" >> "$run_dir/restore.txt"
  echo "ENCRYPTED RESTORE FAIL: pointer rename failed; verification passed but success not published" >&2
  exit 1
fi
if [ "$(cat "$pointer")" != "$run_dir" ]; then
  if [ "$before_ptr" != "NONE" ]; then printf '%s
' "$before_ptr" > "$ptr_tmp" && mv -f "$ptr_tmp" "$pointer"; else echo "pointer verification required" >&2; fi
  printf '%s
' "pointer_commit=FAILED (content verify failed; previous pointer restored)" >> "$run_dir/restore.txt"
  echo "ENCRYPTED RESTORE FAIL: pointer content verify failed; previous pointer restored" >&2
  exit 1
fi

# 8) 指针已提交：定稿 OK 证据（此后无会把成功变成失败的必要步骤；定稿失败仅告警，指针为准）
{
  echo "restore-encrypted: OK"
  echo "timestamp_utc=$stamp"
  echo "run_dir=$run_dir"
  echo "ciphertext=$enc"
  echo "cipher_sha256=$actual_enc"
  echo "manifest=$manifest"
  echo "baseline_counts=$baseline"
  echo "target_volume=$volume (new independent volume; live project pgdata untouched)"
  echo "target_container=$container"
  echo "manifest_record_id=$record_id"
  echo "manifest_identity_sha256=$identity_fp"
  echo "roles_check=PASS"
  echo "role_permission_check=PASS (mi_local_wechat: bind execute only; PUBLIC: none)"
  echo "record_fingerprint_check=PASS"
  echo "identity_fingerprint_check=PASS"
  echo "count_match=PASS"
  echo "digest_check=PASS"
  echo "plaintext_files=none"
  echo "head=$(ft_git_head)"
  echo "pointer=$pointer"
} > "$run_dir/restore.txt" || echo "WARN: OK evidence finalize failed; pointer remains authoritative" >&2
ft_log "encrypted restore OK pointer=$pointer" || echo "WARN: evidence log failed; pointer remains authoritative" >&2
echo "encrypted restore OK; pointer=$pointer; run_dir=$run_dir"
