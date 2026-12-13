#!/usr/bin/env bash
# family-test 回滚：切回目标镜像，并确认【实际运行】的镜像身份与健康。
# 重建或探活失败返回非零并清楚报告；与 update 共用 ft_switch_api_image / ft_assert_api_image。
# 数据库卷与备份一律保留，不删任何资源。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

target="${1:-}"
target_id="${2:-}"
if [ -z "$target" ]; then
  record="$(ft_load_previous_image)" || exit 2
  target="$(printf '%s
' "$record" | sed -n '1p')"
  target_id="$(printf '%s
' "$record" | sed -n '2p')"
elif [ -z "$target_id" ]; then
  # 显式回退也必须带不可变 ID；只有当它与回退记录（单文件两行）同名时才从记录取 ID
  if record="$(ft_load_previous_image 2>/dev/null)" && [ "$(printf '%s
' "$record" | sed -n '1p')" = "$target" ]; then
    target_id="$(printf '%s
' "$record" | sed -n '2p')"
  fi
  if [ -z "$target_id" ]; then
    echo 'ROLLBACK FAIL: explicit target needs an immutable id: rollback.sh <tag> <image-id>' >&2
    exit 2
  fi
fi
# 切换前校验：标签当前解析到的 ID 必须与记录一致，否则同名重标会绕过校验；此步不动运行实例
if ! ft_require_image_id "$target" "$target_id"; then
  echo 'ROLLBACK FAIL: refusing to switch; running instance untouched; volume retained' >&2
  exit 3
fi

current="$MI_FT_API_IMAGE"
ft_log "rollback start current=$current target=$target"

if ft_switch_api_image "$target" "$target_id"; then
  running="$(ft_api_image)"
  echo "rollback OK: $current -> $target; running_identity=$running; health=OK; volume retained; no files/volumes deleted" >> "$FT_EVIDENCE_DIR/rollback.txt"
  ft_log "rollback OK target=$target running=$running"
  echo "rollback OK; target=$target; running=$running; volume retained"
  exit 0
fi

running="$(ft_api_image 2>/dev/null || echo unknown)"
echo "ROLLBACK FAIL: $current -> $target; running_identity=$running; identity/health check failed; volume retained; manual intervention required" >> "$FT_EVIDENCE_DIR/rollback.txt"
ft_log "rollback FAILED target=$target running=$running"
echo "ROLLBACK FAIL: target=$target could not be confirmed healthy (running=$running); volume retained; manual intervention required" >&2
exit 1
