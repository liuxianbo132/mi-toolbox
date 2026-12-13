#!/usr/bin/env bash
# family-test 首次部署：生成仓库外凭据 → 构建镜像 → 启动 → 健康检查。
# 不删除任何文件/卷；项目资源已存在时直接拒绝。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"

ft_ensure_env
ft_load_env
ft_log "deploy start project=$MI_FT_PROJECT head=$(ft_git_head)"

ids="$(docker --context "$FT_CONTEXT" ps -aq --filter "label=com.docker.compose.project=$MI_FT_PROJECT" 2>/dev/null || true)"
volume="$MI_FT_PROJECT"'_pgdata'
if [ -n "$ids" ] || docker --context "$FT_CONTEXT" volume inspect "$volume" >/dev/null 2>&1; then
  echo "REFUSE: project resources already exist (project=$MI_FT_PROJECT, volume=$volume)." >&2
  echo "Use healthcheck.sh / update.sh / rollback.sh. No deletion is performed." >&2
  exit 2
fi

port_check="$(netstat -ano 2>/dev/null | grep -E "127.0.0.1:$MI_FT_API_PORT[[:space:]]+.*LISTENING" || true)"
if [ -n "$port_check" ]; then
  echo "REFUSE: loopback port $MI_FT_API_PORT is already listening." >&2
  exit 2
fi

if [[ "${MI_FT_OFFLINE:-0}" == 1 ]]; then
  docker --context "$FT_CONTEXT" image inspect "$MI_FT_API_IMAGE" >/dev/null
else
  ft_compose build --pull=false init
fi
ft_compose up --no-build --pull never -d --wait --wait-timeout 180
bash "$(dirname "${BASH_SOURCE[0]}")/healthcheck.sh"

{
  echo "deploy: OK"
  echo "project=$MI_FT_PROJECT"
  echo "head=$(ft_git_head)"
  echo "api_port=127.0.0.1:$MI_FT_API_PORT"
  echo "image=$MI_FT_API_IMAGE"
  echo "published_ports=$(docker --context "$FT_CONTEXT" compose --project-name "$MI_FT_PROJECT" --env-file "$ft_env_win" -f "$ft_compose_win" ps --format json 2>/dev/null | tr -d '\n' | cut -c1-400)"
} >> "$FT_EVIDENCE_DIR/deploy.txt"
ft_log "deploy OK"
echo "family-test deployed; health OK; evidence=$FT_EVIDENCE_DIR"
