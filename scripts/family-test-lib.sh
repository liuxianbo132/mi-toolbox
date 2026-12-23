#!/usr/bin/env bash
# family-test 共享函数库。仅做本机环回演练；凭据与备份都在仓库外。
set -euo pipefail
umask 077

FT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FT_STATE_DIR="${MI_FT_STATE_DIR:-$HOME/.mi-family-test}"
FT_EVIDENCE_DIR="${MI_FT_EVIDENCE_DIR:-$FT_STATE_DIR/evidence}"
FT_CONTEXT="${MI_FT_CONTEXT:-$(docker context show)}"
FT_COMPOSE_FILE="$FT_ROOT/compose.family-test.yaml"

mkdir -p "$FT_STATE_DIR" "$FT_STATE_DIR/backups" "$FT_EVIDENCE_DIR"

# Windows 原生可执行程序需要 Windows 风格路径
ft_winpath() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi
}

ft_env_file="$FT_STATE_DIR/runtime.env"
ft_env_win="$(ft_winpath "$ft_env_file")"
ft_compose_win="$(ft_winpath "$FT_COMPOSE_FILE")"

ft_rand_hex() {
  node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))'
}

# 运行时 env 文件不存在才生成；已存在则复用（绝不覆盖、绝不删除）
ft_ensure_env() {
  if [ -f "$ft_env_file" ]; then
    echo "runtime env exists (reuse): $ft_env_file"
    return
  fi
  local j r t d
  j="$(ft_rand_hex)"; r="$(ft_rand_hex)"; t="$(ft_rand_hex)"; d="$(ft_rand_hex)"
  umask 077
  {
    printf 'MI_FT_PROJECT=%s\n' "${MI_FT_PROJECT:-mi-family-test}"
    printf 'MI_FT_API_PORT=%s\n' "${MI_FT_API_PORT:-45510}"
    printf 'MI_FT_API_IMAGE=%s\n' "${MI_FT_API_IMAGE:-mi-family-test-api:local}"
    printf 'MI_FT_DB_PASSWORD=%s\n' "$d"
    printf 'MI_FT_REST_PASSWORD=%s\n' "$r"
    printf 'MI_FT_JOBS_PASSWORD=%s\n' "$j"
    printf 'MI_FT_JWT_SECRET=%s\n' "$t"
  } > "$ft_env_file"
  echo "runtime env created (mode 600): $ft_env_file"
}

ft_load_env() {
  [ -f "$ft_env_file" ] || { echo "missing runtime env; run deploy.sh first" >&2; return 1; }
  local line key value
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" == '#'* ]] && continue
    key="${line%%=*}"; value="${line#*=}"
    if [[ "$line" != *=* ]]; then
      echo "invalid runtime configuration" >&2; return 1
    fi
    if [[ "$key" == MI_VISION_ALLOWED_MODELS ]]; then
      [[ "$value" =~ ^[A-Za-z0-9_./:,-]*$ ]] || { echo "invalid vision model list" >&2; return 1; }
    elif [[ "$key" == MI_WECOM_TO_USER ]]; then
      [[ "$value" =~ ^(@all|[A-Za-z0-9_.-]+(\|[A-Za-z0-9_.-]+)*)?$ ]] || { echo "invalid wecom recipient" >&2; return 1; }
    elif [[ "$key" == MI_MED_REMINDER_WEBHOOK_URL ]]; then
      local webhook_re='^[A-Za-z0-9_./:@?&=%-]*$'
      [[ "$value" =~ $webhook_re ]] || { echo "invalid webhook url" >&2; return 1; }
    elif [[ ! "$key" =~ ^MI_((FT|WECHAT)_[A-Z_]+|MED_REMINDER_(ENABLED|TEMPLATE_ID|OPENID_KEY|MINIPROGRAM_STATE|LEAD_MINUTES|TIMEZONE|WEBHOOK_TYPE)|WECOM_(CORP_ID|AGENT_ID|SECRET)|VISION_(PROVIDER|API_KEY|MODEL|OCR_MODEL|BASE_URL|TIMEOUT_MS|ENABLE_THINKING|DAILY_QUOTA)|VOICE_(API_KEY|HOUSEHOLD_ID))$ || ! "$value" =~ ^[A-Za-z0-9_./:@-]*$ ]]; then
      echo "invalid runtime configuration" >&2; return 1
    fi
    export "$key=$value"
  done < "$ft_env_file"
  if [ -n "${MI_WECHAT_AUTO_REGISTER:-}" ]; then
    [[ "$MI_WECHAT_AUTO_REGISTER" == "0" || "$MI_WECHAT_AUTO_REGISTER" == "1" ]] || { echo "invalid MI_WECHAT_AUTO_REGISTER" >&2; return 1; }
  fi
  if [ -n "${MI_VISION_DAILY_QUOTA:-}" ]; then
    [[ "$MI_VISION_DAILY_QUOTA" =~ ^[0-9]+$ ]] && (( 10#$MI_VISION_DAILY_QUOTA >= 0 && 10#$MI_VISION_DAILY_QUOTA <= 1000 )) || { echo "invalid MI_VISION_DAILY_QUOTA" >&2; return 1; }
  fi
  if [ -n "${MI_VOICE_API_KEY:-}" ] || [ -n "${MI_VOICE_HOUSEHOLD_ID:-}" ]; then
    [[ -n "${MI_VOICE_API_KEY:-}" && ${#MI_VOICE_API_KEY} -ge 32 ]] || { echo "invalid MI_VOICE_API_KEY" >&2; return 1; }
    [[ "${MI_VOICE_HOUSEHOLD_ID:-}" =~ ^[1-9][0-9]{0,18}$ ]] || { echo "invalid MI_VOICE_HOUSEHOLD_ID" >&2; return 1; }
  fi
  if [ -s "$FT_STATE_DIR/current-image" ]; then
    MI_FT_API_IMAGE="$(cat "$FT_STATE_DIR/current-image")"
    export MI_FT_API_IMAGE
  fi
  if [ -n "${MI_FT_RECOVERY_PROJECT:-}" ]; then
    [[ "$MI_FT_RECOVERY_PROJECT" =~ ^mi-recovered-[a-z0-9-]+$ && "$MI_FT_RECOVERY_PROJECT" != "$MI_FT_PROJECT" && "${MI_FT_RECOVERY_PORT:?}" != "$MI_FT_API_PORT" ]] || return 1
    export MI_FT_PROJECT="$MI_FT_RECOVERY_PROJECT" MI_FT_API_PORT="$MI_FT_RECOVERY_PORT"
  fi
  [[ "$MI_FT_API_IMAGE" =~ ^[A-Za-z0-9][A-Za-z0-9_.:/-]+$ ]] || return 1
  : "${MI_FT_PROJECT:?runtime env missing project}"
  : "${MI_FT_API_PORT:?runtime env missing api port}"
  [[ "$MI_FT_PROJECT" =~ ^mi-[a-z0-9-]{1,50}$ && "$MI_FT_API_PORT" =~ ^[1-9][0-9]{3,4}$ ]] || return 1
  (( MI_FT_API_PORT <= 65535 )) || return 1
}

ft_compose() {
  # MI_FT_COMPOSE_OVERRIDE：可选的项目级 Compose 覆盖（如地址池耗尽时的子网指定）
  local override_args=()
  if [ -n "${MI_FT_COMPOSE_OVERRIDE:-}" ] && [ -f "$MI_FT_COMPOSE_OVERRIDE" ]; then
    override_args=(-f "$(ft_winpath "$MI_FT_COMPOSE_OVERRIDE")")
  fi
  docker --context "$FT_CONTEXT" compose \
    --project-name "$MI_FT_PROJECT" \
    --env-file "$ft_env_win" \
    -f "$ft_compose_win" \
    "${override_args[@]}" "$@"
}

ft_log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$FT_EVIDENCE_DIR/commands.log"
}

# 脱敏：只记录状态与计数，不记录 token / 密码
ft_redact() {
  sed -E 's/(Bearer )[A-Za-z0-9._-]+/\1<redacted>/g; s/[a-f0-9]{64}/<hex64-redacted>/g' "$@"
}

ft_git_head() {
  if [ -s "$FT_ROOT/RELEASE" ]; then cat "$FT_ROOT/RELEASE"; else git -C "$FT_ROOT" rev-parse HEAD; fi
}

# 唯一时间戳（秒 + 6 位随机），用于目录/卷，避免重复执行串用
ft_stamp() {
  printf '%s-%s' "$(date -u +%Y%m%dT%H%M%SZ)" "$(ft_rand_hex | cut -c1-6)"
}

ft_run_dir() {
  local d="$FT_EVIDENCE_DIR/$1-$(ft_stamp)"
  mkdir -p "$d"
  printf '%s\n' "$d"
}

ft_service_id() {
  docker --context "$FT_CONTEXT" ps -aq \
    --filter "label=com.docker.compose.project=$MI_FT_PROJECT" \
    --filter "label=com.docker.compose.service=$1" | head -1
}

# 从某个容器（备份探针或恢复卷）读取最新合成记录 ID；只在该容器内查询
ft_latest_synth_id() {
  local ctr="$1"
  docker --context "$FT_CONTEXT" exec "$ctr" psql -U mi_admin -d mi_toolbox -At -c \
    "SELECT id FROM public.items WHERE name LIKE 'FT-SYNTH-%' ORDER BY id DESC LIMIT 1;"
}

# 合成记录指纹 = sha256("id|name")，从指定容器查询；不依赖工作树 watch 文件
ft_synth_fingerprint() {
  local ctr="$1" id="$2" row
  row="$(docker --context "$FT_CONTEXT" exec "$ctr" psql -U mi_admin -d mi_toolbox -At -F '|' \
    -c "SELECT id, name FROM public.items WHERE id = $id AND name LIKE 'FT-SYNTH-%';")" || return 1
  [ -n "$row" ] || return 1
  case "$row" in
    "$id|FT-SYNTH-"*) ;;
    *) return 1 ;;
  esac
  printf '%s\n' "$row" | sha256sum | cut -d' ' -f1
}

# 镜像与容器的不可变身份：tag 可被重标，镜像 ID 与容器 ID 不会。
ft_image_id() {
  docker --context "$FT_CONTEXT" image inspect --format '{{.Id}}' "$1" 2>/dev/null
}

ft_api_container_id() {
  ft_service_id api
}

# 回退记录：单文件两行（标签、不可变 ID），一次 mv 完成原子替换，避免“两个文件写一半”的不一致
ft_save_previous_image() {
  local tag="$1" id="$2" tmp="$FT_STATE_DIR/previous-image.$$.tmp"
  [ -n "$tag" ] && [ -n "$id" ] || { echo 'IDENTITY FAIL: previous image needs tag and id' >&2; return 1; }
  printf '%s\n%s\n' "$tag" "$id" > "$tmp" || { echo 'IDENTITY FAIL: cannot write rollback record' >&2; return 1; }
  mv "$tmp" "$FT_STATE_DIR/previous-image"
}


# 读取回退记录（默认与显式参数共用）。一次打开、一次读取，避免跨版本拼接。
ft_load_previous_image() {
  local record tag id
  [ -f "$FT_STATE_DIR/previous-image" ] || { echo 'ROLLBACK FAIL: no previous image recorded' >&2; return 1; }
  record="$(cat "$FT_STATE_DIR/previous-image")" || { echo 'ROLLBACK FAIL: cannot read previous-image record' >&2; return 1; }
  tag="$(printf '%s\n' "$record" | sed -n '1p')"
  id="$(printf '%s\n' "$record" | sed -n '2p')"
  [ -n "$tag" ] || { echo 'ROLLBACK FAIL: previous-image record is empty' >&2; return 1; }
  if [ -z "$id" ]; then
    echo 'ROLLBACK FAIL: previous-image record has no immutable id (legacy record); refusing to trust the tag alone.' >&2
    echo 'Fix: take the image id from your trusted pre-upgrade record (the tag alone is not proof) and write both lines yourself:' >&2
    echo '  printf "%s\n%s\n" <tag> <image-id> > previous-image' >&2
    echo 'Do not resolve the id from the current tag: it may already have been retagged.' >&2
    return 1
  fi
  printf '%s\n%s\n' "$tag" "$id"
}


# 切换前校验：标签当前解析到的 ID 必须等于记录值（同名重标即失败），且不触碰运行实例。
ft_require_image_id() {
  local tag="$1" want="$2" got
  [ -n "$want" ] || { echo "IDENTITY FAIL: no recorded id for $tag" >&2; return 1; }
  got="$(ft_image_id "$tag")" || { echo "IDENTITY FAIL: tag $tag missing locally" >&2; return 1; }
  if [ "$got" != "$want" ]; then
    echo "IDENTITY FAIL: tag $tag now resolves to $got, recorded $want (same-name retag)" >&2
    return 1
  fi
  return 0
}

# 读取 api 容器【实际运行】的镜像身份（不是 env 文件里的期望值）
ft_api_image() {
  local id; id="$(ft_service_id api)"
  [ -n "$id" ] || { echo "NO_API_CONTAINER" >&2; return 1; }
  docker --context "$FT_CONTEXT" inspect "$id" --format '{{.Config.Image}}'
}

# 手动与自动路径共用的判定：镜像身份 + 容器状态 + 健康检查
ft_assert_api_image() {
  local expected="$1" expected_id_arg="${2:-}" actual status id
  if ! actual="$(ft_api_image)"; then
    echo "SWITCH FAIL: api container missing" >&2
    return 1
  fi
  if [ "$actual" != "$expected" ]; then
    echo "SWITCH FAIL: image identity mismatch: running=$actual expected=$expected" >&2
    return 1
  fi
  local expected_id running_id
  if [ -n "$expected_id_arg" ]; then
    expected_id="$expected_id_arg"
  elif ! expected_id="$(ft_image_id "$expected")"; then
    echo "SWITCH FAIL: tagged image missing locally: $expected" >&2
    return 1
  fi
  id="$(ft_service_id api)"
  running_id="$(docker --context "$FT_CONTEXT" inspect "$id" --format '{{.Image}}')"
  if [ "$running_id" != "$expected_id" ]; then
    echo "SWITCH FAIL: container image id mismatch: running=$running_id expected=$expected_id" >&2
    return 1
  fi
  status="$(docker --context "$FT_CONTEXT" inspect "$id" --format '{{.State.Status}}')"
  if [ "$status" != "running" ]; then
    echo "SWITCH FAIL: api container status=$status expected=running" >&2
    return 1
  fi
  if ! bash "$(dirname "${BASH_SOURCE[0]}")/healthcheck.sh" >/dev/null 2>&1; then
    echo "SWITCH FAIL: healthcheck failed for image=$expected" >&2
    return 1
  fi
  echo "SWITCH OK: image=$actual status=$status health=OK"
  return 0
}

# Write the chosen image only after verifying the running container. Credentials stay untouched.
ft_switch_api_image() {
  local tag="$1" expected_id="${2:-}" before="$MI_FT_API_IMAGE" tmp="$FT_STATE_DIR/current-image.$$"
  [[ "$tag" =~ ^[A-Za-z0-9][A-Za-z0-9_.:/-]+$ ]] || return 1
  # 重建前统一复核：标签当前解析 ID 必须与记录一致；不一致直接放弃，不触发 compose
  if ! ft_require_image_id "$tag" "${expected_id:-$(ft_image_id "$tag")}"; then
    echo "SWITCH FAIL: identity check before rebuild failed for $tag" >&2
    return 1
  fi
  export MI_FT_API_IMAGE="$tag"
  if ft_compose up -d --force-recreate --no-deps --no-build --pull never api >/dev/null 2>&1 &&
     ft_assert_api_image "$tag" "$expected_id" && printf '%s\n' "$tag" > "$tmp" && mv "$tmp" "$FT_STATE_DIR/current-image"; then
    return 0
  fi
  export MI_FT_API_IMAGE="$before"
  echo "SWITCH FAIL: $tag did not pass the running image and health checks" >&2
  return 1
}

# 探针容器准备：全新独立卷 + 隔离容器（无网络）+ NOLOGIN 占位角色，输出 "卷名|容器名"
ft_probe_setup() {
  local label="$1"
  local vol="${MI_FT_PROJECT}-probe-${label}_pgdata"
  local ctr="${MI_FT_PROJECT}-probe-${label}"
  local pw; pw="$(ft_rand_hex)" || return 1
  local storage=(-v "$vol:/var/lib/postgresql/data")
  if [[ "$label" == enc-* ]]; then
    vol=tmpfs
    storage=(--tmpfs "/var/lib/postgresql/data:rw,size=1536m")
  else
    if docker --context "$FT_CONTEXT" volume inspect "$vol" >/dev/null 2>&1; then return 1; fi
    docker --context "$FT_CONTEXT" volume create "$vol" >/dev/null || return 1
  fi
  docker --context "$FT_CONTEXT" run -d --name "$ctr" --network none \
    -e POSTGRES_DB=mi_toolbox -e POSTGRES_USER=mi_admin -e "POSTGRES_PASSWORD=$pw" \
    "${storage[@]}" postgres:17 >/dev/null || return 1
  local i=0
  for i in $(seq 1 40); do
    if docker --context "$FT_CONTEXT" exec "$ctr" pg_isready -h 127.0.0.1 -U mi_admin -d mi_toolbox >/dev/null 2>&1; then break; fi
    sleep 2
  done
  docker --context "$FT_CONTEXT" exec -i "$ctr" psql -qX -U mi_admin -d mi_toolbox -v ON_ERROR_STOP=1 <<'SQL' || return 1
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mi_local_rest') THEN CREATE ROLE mi_local_rest NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mi_local_job') THEN CREATE ROLE mi_local_job NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mi_local_wechat') THEN CREATE ROLE mi_local_wechat NOLOGIN; END IF;
END
$$;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
SQL
  printf '%s|%s\n' "$vol" "$ctr"
}

ft_probe_counts() {
  local ctr="$1" counts_out="$2"
  local extra="" expected=13
  local client=(docker --context "$FT_CONTEXT" exec "$ctr" psql -XAtq -U mi_admin -d mi_toolbox -v ON_ERROR_STOP=1)
  local identity photos
  local revoked
  revoked="$("${client[@]}" -c "SELECT to_regclass('mi_local.revoked_sessions') IS NOT NULL")" || return 1
  [[ "$revoked" =~ ^[tf]$ ]] || return 1
  if [[ "$revoked" == t ]]; then
    extra+=" UNION ALL SELECT 'revoked_sessions', count(*) FROM mi_local.revoked_sessions"
    expected=$((expected + 1))
  fi
  identity="$("${client[@]}" -c "SELECT to_regclass('mi_stage.wechat_identity') IS NOT NULL")" || return 1
  photos="$("${client[@]}" -c "SELECT to_regclass('mi_local.item_photos') IS NOT NULL")" || return 1
  [[ "$identity" =~ ^[tf]$ && "$photos" =~ ^[tf]$ ]] || return 1
  if [[ "$identity" == t ]]; then
    extra+=" UNION ALL SELECT 'wechat_identities', count(*) FROM mi_stage.wechat_identity"
    expected=$((expected + 1))
  fi
  if [[ "$photos" == t ]]; then
    extra+=" UNION ALL SELECT 'item_photos', count(*) FROM mi_local.item_photos"
    expected=$((expected + 1))
  fi
  "${client[@]}" -F '|' -c "
SELECT 'households', count(*) FROM public.households
UNION ALL SELECT 'members', count(*) FROM public.members
UNION ALL SELECT 'items', count(*) FROM public.items
UNION ALL SELECT 'batches', count(*) FROM public.batches
UNION ALL SELECT 'records', count(*) FROM public.records
UNION ALL SELECT 'plans', count(*) FROM public.medication_plans
UNION ALL SELECT 'doses', count(*) FROM public.medication_doses
UNION ALL SELECT 'locations', count(*) FROM public.locations
UNION ALL SELECT 'allergies', count(*) FROM public.allergies
UNION ALL SELECT 'drug_links', count(*) FROM public.drug_allergy_links
UNION ALL SELECT 'plan_requests', count(*) FROM public.medication_plan_requests
UNION ALL SELECT 'stock_requests', count(*) FROM public.stock_intake_requests
UNION ALL SELECT 'migrations', count(*) FROM mi_local.initialized
$extra ORDER BY 1;" > "$counts_out" || return 1
  [[ -s "$counts_out" && "$(grep -Ec '^[a-z_]+[|][0-9]+$' "$counts_out")" == "$expected" ]]
}

# 管道探针：已完成 GCM 认证与摘要核对的内存明文经管道进入独立 pg_restore，不生成明文文件。
# 用法: ft_probe_pipe <label> <counts_out> <keyfile> <ciphertext> <expectedPlainSha>
ft_probe_pipe() {
  local label="$1" counts_out="$2" keyfile="$3" enc="$4" expected_plain="$5"
  local setup; setup="$(ft_probe_setup "$label")" || return 1
  local vol="${setup%%|*}" ctr="${setup##*|}"
  if ! node "$FT_ROOT/scripts/family-test-crypto.mjs" decrypt "$keyfile" "$enc" --stdout "$expected_plain" \
      | docker --context "$FT_CONTEXT" exec -i "$ctr" pg_restore --exit-on-error --single-transaction -U mi_admin -d mi_toolbox; then
    echo "PROBE PIPE FAIL: decrypt or pg_restore failed" >&2
    return 1
  fi
  ft_probe_counts "$ctr" "$counts_out" || return 1
  printf 'probe_volume=%s\nprobe_container=%s\n' "$vol" "$ctr"
}

# 明文备份路径（restore.sh / backup.sh）沿用文件探针；行为与已验收版本一致
ft_restore_probe() {
  local dump="$1" label="$2" counts_out="$3"
  local setup; setup="$(ft_probe_setup "$label")" || return 1
  local vol="${setup%%|*}" ctr="${setup##*|}"
  if ! docker --context "$FT_CONTEXT" exec -i "$ctr" \
      pg_restore --exit-on-error --single-transaction -U mi_admin -d mi_toolbox < "$dump"; then
    echo "RESTORE PROBE FAIL: dump could not be restored (integrity check failed)" >&2
    return 1
  fi
  ft_probe_counts "$ctr" "$counts_out" || return 1
  printf 'probe_volume=%s\nprobe_container=%s\n' "$vol" "$ctr"
}
