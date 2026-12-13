#!/usr/bin/env bash
# family-test 更新：默认构建【新版本标签】并保留旧镜像身份；切换/回退共用同一判定。
# 用法: update.sh [--image <tag>]   手动与自动路径都走 ft_switch_api_image + ft_assert_api_image
# 重建失败或探活失败返回非零；自动回退也用同一判定，回退失败同样非零并清楚报告。
set -euo pipefail
# shellcheck disable=SC1091
. "$(dirname "${BASH_SOURCE[0]}")/family-test-lib.sh"
ft_load_env

new_image=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --image) new_image="${2:-}"; shift 2 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

old_image="$MI_FT_API_IMAGE"
mode="manual"
# 升级前固定旧镜像的不可变 ID 与运行容器 ID；tag 被重标或旧镜像缺失时无法安全回退，直接拒绝。
old_image_id="$(ft_image_id "$old_image")"
if [ -z "$old_image_id" ]; then
  echo "UPDATE FAIL: old image $old_image missing locally; cannot guarantee rollback" >&2
  exit 1
fi
old_container_id="$(ft_api_container_id || true)"
if [ -n "$old_container_id" ]; then
  old_running_id="$(docker --context "$FT_CONTEXT" inspect "$old_container_id" --format '{{.Image}}')"
  if [ "$old_running_id" != "$old_image_id" ]; then
    echo "UPDATE FAIL: running api container image id $old_running_id != tag $old_image ($old_image_id); resolve drift before updating" >&2
    exit 1
  fi
fi
if [ -z "$new_image" ]; then
  mode="auto-build"
  # 不覆盖 :local 等旧身份；用 Git HEAD + 唯一时间戳生成新标签
  new_image="${MI_FT_API_IMAGE%:*}:$(ft_git_head | cut -c1-12)-$(date -u +%Y%m%dT%H%M%SZ)"
  if ! docker --context "$FT_CONTEXT" build --pull=false -t "$new_image" \
      -f "$(ft_winpath "$FT_ROOT/server/Dockerfile")" "$(ft_winpath "$FT_ROOT")" >/dev/null 2>&1; then
    echo "UPDATE FAIL: build failed for new image $new_image; old image $old_image untouched" >&2
    exit 1
  fi
  echo "built new image=$new_image (old image identity $old_image retained)"
fi

new_image_id="$(ft_image_id "$new_image")"
if [ -z "$new_image_id" ]; then
  echo "UPDATE FAIL: new image $new_image not present locally after build/pull" >&2
  exit 1
fi
if [ "$new_image_id" = "$old_image_id" ]; then
  echo "UPDATE FAIL: new image id equals old ($new_image_id); refusing no-op update" >&2
  exit 1
fi
if [ "$new_image" = "$old_image" ] && [ "$new_image_id" != "$old_image_id" ]; then
  echo "UPDATE FAIL: same-name retag would overwrite the rollback identity ($new_image); build a new tag instead" >&2
  exit 1
fi

# 先用候选镜像对现有数据库运行幂等迁移。回滚只切应用镜像，保留向后兼容的迁移。
if ! MI_FT_API_IMAGE="$new_image" ft_compose run -T --no-deps --pull never init >/dev/null 2>&1; then
  ft_log "update migration failed image=$new_image"
  echo "UPDATE FAIL: candidate initialization failed; running image $old_image untouched" >&2
  exit 1
fi

# 回退记录成对写入（标签 + 升级前不可变 ID），避免只记标签导致同名重标绕过校验
ft_save_previous_image "$old_image" "$old_image_id"
ft_log "update start mode=$mode old=$old_image new=$new_image"

if ft_switch_api_image "$new_image" "$new_image_id"; then
  running="$(ft_api_image)"
  {
    echo "mode=$mode"
    echo "old_image=$old_image"
    echo "old_image_id=$old_image_id"
    echo "old_container_id=${old_container_id:-none}"
    echo "new_image=$new_image"
    echo "new_image_id=$new_image_id"
    echo "running_image_identity=$running"
    echo "identity_changed=$([ "$running" != "$old_image" ] && echo yes || echo no)"
    echo "health=OK"
    echo "note=old image identity retained; database volume retained"
  } >> "$FT_EVIDENCE_DIR/image-identity.txt"
  echo "update OK: $old_image -> $new_image (running=$running, old identity retained)" >> "$FT_EVIDENCE_DIR/update.txt"
  ft_log "update OK new=$new_image running=$running"
  echo "update OK; old=$old_image new=$new_image running=$running; volume retained"
  exit 0
fi

# 新镜像切换失败：用同一判定自动回退。回退前复核旧镜像 ID 未被替换。
if [ "$(ft_image_id "$old_image")" != "$old_image_id" ]; then
  echo "ROLLBACK FAIL: old image $old_image ($old_image_id) no longer present or was retagged; manual intervention required" >&2
  exit 1
fi
if ft_switch_api_image "$old_image" "$old_image_id"; then
  running="$(ft_api_image)"
  echo "update FAILED: new=$new_image failed identity/health; auto-rolled back to $old_image (running=$running); volume retained" >> "$FT_EVIDENCE_DIR/update.txt"
  {
    echo "mode=$mode"
    echo "failed_new_image=$new_image"
    echo "rolled_back_to=$old_image"
    echo "running_image_identity=$running"
    echo "health=OK"
  } >> "$FT_EVIDENCE_DIR/image-identity.txt"
  ft_log "update failed and auto-rolled back to=$old_image running=$running"
  echo "update FAILED; auto-rolled back to $old_image; volume retained" >&2
  exit 1
fi

echo "update FAILED: new=$new_image failed AND auto-rollback to $old_image failed; manual intervention required; volume retained" >> "$FT_EVIDENCE_DIR/update.txt"
echo "ROLLBACK FAILED: target=$old_image; running=$(ft_api_image 2>/dev/null || echo unknown); volume retained" >> "$FT_EVIDENCE_DIR/rollback.txt"
ft_log "update and auto-rollback both FAILED new=$new_image old=$old_image"
echo "update FAILED; auto-rollback to $old_image also FAILED; manual intervention required; volume retained" >&2
exit 1
