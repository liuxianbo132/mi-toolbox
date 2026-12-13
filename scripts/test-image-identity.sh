#!/usr/bin/env bash
# 离线替身测试：不接触真实 Docker，不删除任何文件（临时目录全部保留）。
# 用假 docker/curl 实际调用 scripts/rollback.sh 入口，验证：
#   A 旧记录缺 ID → 中断（exit 2），零重建
#   B 同名重标   → 中断（exit 3），零重建
#   C 记录与标签一致 → 切换成功（exit 0），重建一次，容器镜像 ID 等于记录
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
base="$(mktemp -d)"
bin="$base/bin"
mkdir -p "$bin"

cat > "$bin/docker" <<'SHIM'
#!/usr/bin/env bash
set -euo pipefail
state="${SHIM_STATE:?}"; log="${SHIM_LOG:?}"
sub=""
for a in "$@"; do
  case "$a" in
    context|image|compose|ps|inspect) sub="$a"; break ;;
  esac
done
key() { printf '%s' "$1" | tr '/: ' '___'; }
case "$sub" in
  context) echo desktop-linux ;;
  image)
    tag="${!#}"; printf 'IMAGE %s
' "$tag" >> "$log"; f="$state/img_$(key "$tag").id"
    [ -f "$f" ] || { echo "shim: no image $tag" >&2; exit 1; }
    cat "$f" ;;
  compose)
    printf 'COMPOSE\n' >> "$log"
    idf="$state/img_$(key "${MI_FT_API_IMAGE:?}").id"
    [ -f "$idf" ] && cp "$idf" "$state/ctr_current.image"
    exit 0 ;;
  ps) echo ctr-current ;;
  inspect)
    case "$*" in
      *Labels*) printf 'api|{"3000/tcp":[{"HostIp":"127.0.0.1","HostPort":"%s"}]}\n' "${MI_FT_API_PORT:?}" ;;
      *'{{.Config.Image}}'*) printf '%s
' "${MI_FT_API_IMAGE:?}" ;;
      *'{{.Image}}'*) cat "$state/ctr_current.image" ;;
      *'State.Status'*) echo running ;;
      *'json .NetworkSettings.Ports'*) printf '{"3000/tcp":[{"HostIp":"127.0.0.1","HostPort":"%s"}]}
' "${MI_FT_API_PORT:?}" ;;
      *) echo '' ;;
    esac ;;
  *) echo "shim: unsupported: $*" >&2; exit 2 ;;
esac
SHIM

cat > "$bin/curl" <<'SHIM'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  *'/health'*) printf '{"ready":true}' ;;
  *'/auth/development'*) printf '404' ;;
  *) printf '' ;;
esac
SHIM
chmod +x "$bin/docker" "$bin/curl"
export PATH="$bin:$PATH"

old='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
new='sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
tag='mi-selftest-api:rev2'
hex64a="$(printf '1%.0s' {1..64})"
hex64b="$(printf '2%.0s' {1..64})"
hex64c="$(printf '3%.0s' {1..64})"

prep() { # $1 state dir
  mkdir -p "$1"
  printf 'MI_FT_PROJECT=mi-selftest\nMI_FT_API_PORT=45999\nMI_FT_API_IMAGE=%s\nMI_FT_DB_PASSWORD=%s\nMI_FT_REST_PASSWORD=%s\nMI_FT_JOBS_PASSWORD=%s\nMI_FT_JWT_SECRET=%s\n' \
    "$tag" "$hex64a" "$hex64b" "$hex64c" "$hex64a" > "$1/runtime.env"
  printf '%s\n' "$old" > "$1/ctr_current.image"
  printf '%s\n' "$old" > "$1/img_$(printf '%s' "$tag" | tr '/: ' '___').id"
}

run_case() { # $1 state dir -> echoes "exit rebuilds"
  local st="$1"
  export SHIM_STATE="$st" SHIM_LOG="$st/compose.log" MI_FT_STATE_DIR="$st" MI_FT_CONTEXT=desktop-linux
  : > "$SHIM_LOG"
  set +e
  bash "$root/scripts/rollback.sh" > "$st/rollback.out" 2>&1
  local code=$?
  set -e
  printf '%s %s\n' "$code" "$(grep -c '^COMPOSE' "$SHIM_LOG" || true)"
}

pass=0; fail=0
ok(){ echo "PASS $1"; pass=$((pass+1)); }
bad(){ echo "FAIL $1"; fail=$((fail+1)); }

# A 旧格式记录（只有标签一行）
stA="$base/case-a"; prep "$stA"; printf '%s\n' "$tag" > "$stA/previous-image"
read -r code rebuilds <<< "$(run_case "$stA")"
[ "$code" = 2 ] && ok legacy-exit2 || bad "legacy-exit2 got=$code"
[ "$rebuilds" = 0 ] && ok legacy-no-rebuild || bad "legacy-no-rebuild got=$rebuilds"
image_calls=$(grep -c '^IMAGE' "$stA/compose.log" || true)
[ "$image_calls" = 0 ] && ok legacy-no-image-inspect || bad "legacy-no-image-inspect got=$image_calls"

# B 记录 ID 为旧值，标签被重标成新 ID
stB="$base/case-b"; prep "$stB"; printf '%s\n%s\n' "$tag" "$old" > "$stB/previous-image"
printf '%s\n' "$new" > "$stB/img_$(printf '%s' "$tag" | tr '/: ' '___').id"
read -r code rebuilds <<< "$(run_case "$stB")"
[ "$code" = 3 ] && ok retag-exit3 || bad "retag-exit3 got=$code"
[ "$rebuilds" = 0 ] && ok retag-no-rebuild || bad "retag-no-rebuild got=$rebuilds"

# C 记录与标签一致
stC="$base/case-c"; prep "$stC"; printf '%s\n%s\n' "$tag" "$old" > "$stC/previous-image"
read -r code rebuilds <<< "$(run_case "$stC")"
[ "$code" = 0 ] && ok success-exit0 || bad "success-exit0 got=$code"
[ "$rebuilds" = 1 ] && ok success-one-rebuild || bad "success-one-rebuild got=$rebuilds"
[ "$(cat "$stC/ctr_current.image")" = "$old" ] && ok success-container-id || bad success-container-id

echo "IDENTITY_ENTRY_SELFTEST=$([ "$fail" -eq 0 ] && echo OK || echo FAIL) pass=$pass fail=$fail"
echo "artifacts kept at $base"
[ "$fail" -eq 0 ]
