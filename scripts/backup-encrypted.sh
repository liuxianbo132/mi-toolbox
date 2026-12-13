#!/usr/bin/env bash
# family-test 加密备份：明文不落盘；AES-256-GCM 密钥存仓库外，清单记预期摘要与快照指纹。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

keyfile="$FT_STATE_DIR/backup.key"
if [ ! -f "$keyfile" ]; then
  umask 077
  node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))' > "$keyfile"
fi
stamp="$(ft_stamp)"
out="$FT_STATE_DIR/backups/family-test-enc-$stamp"
mkdir -p "$out"
iv="$(node -e 'process.stdout.write(require("crypto").randomBytes(12).toString("hex"))')"
enc="$out/db.dump.enc"

if ! ft_compose exec -T db pg_dump -Fc -U mi_admin -d mi_toolbox \
  | node "$FT_ROOT/scripts/family-test-crypto.mjs" encrypt "$keyfile" "$iv" "$enc"; then
  echo "ENCRYPTED BACKUP FAIL: dump/encrypt failed; success pointer unchanged" >&2
  exit 1
fi
[ -s "$enc" ] || { echo "ENCRYPTED BACKUP FAIL: empty ciphertext; success pointer unchanged" >&2; exit 1; }

plainsha="$(tr -d '[:space:]' < "$enc.plainsha")"
encsha="$(sha256sum < "$enc" | cut -d' ' -f1)"

# 管道探针：内存解密（GCM 认证 + 摘要核对通过）后经管道进入独立 pg_restore，全程不落明文
if ! probe="$(ft_probe_pipe "enc-$stamp" "$out/counts-from-backup.txt" "$keyfile" "$enc" "$plainsha")"; then
  echo "ENCRYPTED BACKUP FAIL: snapshot probe failed; success pointer unchanged" >&2
  exit 1
fi
container="$(printf '%s
' "$probe" | sed -n 's/^probe_container=//p')"
# A clean or real deployment has no FT-SYNTH fixture. Fingerprint a row in the restored snapshot.
record_id="$(docker --context "$FT_CONTEXT" exec "$container" psql -XAtq -U mi_admin -d mi_toolbox -c "SELECT coalesce(max(id),0) FROM public.items")"
[[ "$record_id" =~ ^[0-9]+$ ]] || exit 1
fingerprint="$(docker --context "$FT_CONTEXT" exec "$container" psql -XAtq -U mi_admin -d mi_toolbox -c "SELECT encode(sha256(convert_to(coalesce((SELECT to_jsonb(t)::text FROM public.items t WHERE id=$record_id),'EMPTY'),'UTF8')),'hex')")"
[[ "$fingerprint" =~ ^[a-f0-9]{64}$ ]] || exit 1
identity_rows="$(docker --context "$FT_CONTEXT" exec "$container" psql -U mi_admin -d mi_toolbox -At -F '|'   -c "SELECT identity_key, coalesce(legacy_key,'-'), user_id, display_name FROM mi_stage.wechat_identity ORDER BY identity_key, user_id;")"
identity_fp="$(printf '%s
' "$identity_rows" | sha256sum | cut -d' ' -f1)"

{
  echo "manifest_version=1"
  echo "timestamp_utc=$stamp"
  echo "project=$MI_FT_PROJECT"
  echo "head=$(ft_git_head)"
  echo "image=$MI_FT_API_IMAGE"
  echo "environment=self-hosted snapshot"
  echo "cipher=aes-256-gcm"
  echo "cipher_iv=$iv"
  echo "encrypted_sha256=$encsha"
  echo "expected_dump_sha256=$plainsha"
  echo "dump_bytes=$(tr -d '[:space:]' < "$enc.plainsize")"
  echo "counts_file=counts-from-backup.txt"
  echo "record_id=$record_id"
  echo "record_fingerprint=$fingerprint"
  echo "record_fingerprint_method=item-jsonb-v2"
  echo "identity_rows_sha256=$identity_fp"
  echo "integrity=PASS"
  echo "key_location=outside repo, mode 600 (never printed)"
} > "$out/manifest.txt"

{
  echo "backup-encrypted: OK"
  echo "dir=$out"
  echo "encrypted_sha256=$encsha"
  echo "plaintext_sha256=$plainsha"
  echo "record_id=$record_id"
  echo "manifest=$out/manifest.txt"
  printf '%s\n' "$probe"
} >> "$FT_EVIDENCE_DIR/backup-encrypted.txt"
docker --context "$FT_CONTEXT" stop "$container" >/dev/null
printf '%s\n' "$out" > "$FT_STATE_DIR/backup-encrypted-latest.$$"
mv "$FT_STATE_DIR/backup-encrypted-latest.$$" "$FT_STATE_DIR/backup-encrypted-latest.txt"
ft_log "encrypted backup OK sha256=$encsha dir=$out"
echo "encrypted backup OK: $enc"
echo "encrypted_sha256=$encsha plaintext_sha256=$plainsha record_id=$record_id"
