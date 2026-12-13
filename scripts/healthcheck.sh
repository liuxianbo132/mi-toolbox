#!/usr/bin/env bash
# family-test 健康检查：应用就绪、开发登录关闭、按实际容器发布绑定校验端口暴露。
# 仅允许 api 的预期环回端口；任何服务多出的宿主映射都判失败，不放行。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

ok=0
for i in $(seq 1 30); do
  body="$(curl -fsS --noproxy '*' --max-time 4 "http://127.0.0.1:$MI_FT_API_PORT/health" 2>/dev/null || true)"
  if [ "$body" = '{"ready":true}' ]; then ok=1; break; fi
  sleep 2
done
[ "$ok" -eq 1 ] || { echo "HEALTH FAIL: /health not ready after retries" >&2; exit 1; }

dev_login="$(curl -sS --noproxy '*' -o /dev/null -w '%{http_code}' --max-time 4 \
  -X POST "http://127.0.0.1:$MI_FT_API_PORT/auth/development" \
  -H 'Content-Type: application/json' -d '{"account":"a"}' 2>/dev/null || echo 000)"
[ "$dev_login" = "404" ] || { echo "HEALTH FAIL: dev login route is $dev_login (expected 404)" >&2; exit 1; }

# 直接从每个容器的实际 NetworkSettings.Ports 读取发布绑定，而不是从 compose 配置推断
bindings="$(for id in $(docker --context "$FT_CONTEXT" ps -q \
  --filter "label=com.docker.compose.project=$MI_FT_PROJECT"); do
  docker --context "$FT_CONTEXT" inspect "$id" \
    --format '{{index .Config.Labels "com.docker.compose.service"}}|{{json .NetworkSettings.Ports}}'
done)"

binding_check="$(MI_FT_EXPECTED_PORT="$MI_FT_API_PORT" MI_FT_BINDINGS="$bindings" node -e '
const expected = process.env.MI_FT_EXPECTED_PORT
const lines = (process.env.MI_FT_BINDINGS || "").split(/\n/).filter(Boolean)
const bad = []
let apiFound = false
for (const line of lines) {
  const sep = line.indexOf("|")
  const svc = line.slice(0, sep)
  let ports = {}
  try { ports = JSON.parse(line.slice(sep + 1)) } catch { bad.push(svc + ":unparsable"); continue }
  const published = []
  for (const [containerPort, val] of Object.entries(ports)) {
    if (Array.isArray(val)) for (const b of val) published.push({ containerPort, ip: b.HostIp, hostPort: b.HostPort })
  }
  if (svc === "api") {
    apiFound = true
    if (published.length !== 1 || published[0].containerPort !== "3000/tcp" ||
        published[0].ip !== "127.0.0.1" || published[0].hostPort !== expected) {
      bad.push("api:" + JSON.stringify(published))
    }
  } else if (published.length > 0) {
    bad.push(svc + ":" + JSON.stringify(published))
  }
}
if (!apiFound) bad.push("api:container-missing")
if (bad.length) { console.log("FAIL " + bad.join("; ")); process.exit(1) }
console.log("OK api=127.0.0.1:" + expected + " others=no-host-binding")
')" || { echo "HEALTH FAIL: published binding check: $binding_check" >&2; exit 1; }

{
  echo "healthcheck: OK"
  echo "health_body=$body"
  echo "dev_login_status=$dev_login (expected 404)"
  echo "binding_check=$binding_check"
  echo "api_image_identity=$(ft_api_image)"
  echo "head=$(ft_git_head)"
} >> "$FT_EVIDENCE_DIR/healthcheck.txt"
ft_log "healthcheck OK dev_login=$dev_login binding=$binding_check image=$(ft_api_image)"
echo "healthcheck OK; dev_login=$dev_login; $binding_check; api_image=$(ft_api_image)"
