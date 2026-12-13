#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
cd "$FT_ROOT"
action="${1:-help}"
shift || true
if [[ -n "${MI_FT_RECOVERY_PROJECT:-}" ]]; then
  case "$action" in
    status|check|healthcheck|recover-new|start|restart|logs|stop) ;;
    *) echo 'Recovery context is reserved for isolated verification' >&2; exit 2 ;;
  esac
fi
case "$action" in
  deploy|backup-encrypted|restore-encrypted|update|rollback|healthcheck|recover-new)
    exec bash "scripts/$action.sh" "$@" ;;
  start|stop|restart|status|logs|observe|check) ft_load_env ;;
  *) echo 'ops.sh deploy|start|stop|restart|status|logs|check|healthcheck|backup-encrypted|restore-encrypted|recover-new|update|rollback|observe [duration_s interval_s]' >&2; exit 2 ;;
esac
case "$action" in
  start|restart)
    if [[ "$action" == restart ]]; then ft_compose stop api rest db; fi
    ft_compose up --no-build --pull never -d --wait --wait-timeout 180
    bash scripts/healthcheck.sh ;;
  stop) ft_compose stop api rest db ;;
  status) ft_compose ps -a ;;
  logs) ft_compose logs --no-color --tail 100 api | ft_redact ;;
  check)
    docker --context "$FT_CONTEXT" compose version
    ft_compose config --quiet
    df -h "$FT_STATE_DIR"
    bash scripts/healthcheck.sh ;;
  observe)
    export DOCKER_CONTEXT="$FT_CONTEXT"
    exec node scripts/observe-stack.mjs "$MI_FT_PROJECT" "$MI_FT_API_PORT" "$FT_EVIDENCE_DIR/observe-$(ft_stamp).ndjson" "${1:-259200}" "${2:-60}" "$FT_STATE_DIR" ;;
esac
