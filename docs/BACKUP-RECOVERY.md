# 备份、恢复与取证

在发布目录设置 MI_FT_STATE_DIR 指向私有目录。备份与版本包保存在不同介质。runtime.env、backup.key、身份 HMAC、域名证书和历史映射由管理员另存加密保险库，单独校验可取回。丢失旧备份密钥不能靠新密钥恢复。记录 RELEASE、SHA256SUMS、镜像 ID 和覆盖配置。用户导出的 CSV/JSON 不能代替数据库备份。

1. 执行 bash scripts/ops.sh backup-encrypted。pg_dump -Fc 后管道加密 AES-256-GCM，密文、摘要、计数、物品指纹、身份指纹及版本位于状态目录 backups/ 下。探针在无网络的 tmpfs 内恢复快照，成功后停止，再原子更新 backup-encrypted-latest.txt。数据库包含照片。明文不写独立 dump 文件。解密上限 512 MiB，超限拒绝，需要更大容量时先重新设计和演练。探针内存盘 1536 MiB，提前监测容量。
2. 执行 bash scripts/ops.sh restore-encrypted 或追加指定 db.dump.enc 路径。核对密文、GCM、明文摘要、表计数、权限、身份及关键记录，创建全新隔离卷。检查 evidence/restore-enc-*/restore.txt。成功指针 restore-encrypted-latest.txt。失败退出非零，不能以某一条 PASS 判断完整成功。恢复卷含明文业务数据，必须放在加密宿主磁盘上并限制 Docker 权限。

## 隔离恢复与续验

使用 [部署手册](DEPLOYMENT.md) 校验后的 `rc6-final-20261214-r4.tgz` 和 `mi-images-rc6-20261214-r4.tar`。以下命令在解压目录、同一专用 Bash 会话执行。先核对 `runtime.env` 和可能优先覆盖标签的 `current-image`，确认实际使用 `mi-codex:rc6-20261214` 及 `image-ids.txt` 所列 ID。`MI_FT_RECOVERY_IMAGE` 只影响额外的 init 调用。恢复读取宿主包内加固 SQL，禁止使用镜像里的旧副本。

异机演练需在独立私有目录备妥原配置、原密钥、完整备份目录和指向它的 `backup-encrypted-latest.txt`，不得覆盖现用状态目录。每轮在 `$MI_FT_STATE_DIR/recovery-$MI_FT_RUN_ID/` 独占保存 `db.dump.enc`、`manifest.txt`、`counts-from-backup.txt` 和成功绑定后才有的 `binding.json`。另留至少一份完整密文及清单的空间，Docker 数据盘另计无网络验证卷、恢复卷、索引及 WAL。失败轮次也占空间。保留原目录和卷，未经批准不得清理。

### 1. 核实最新可信成员状态

在独立可信的最新数据源执行下列只读查询，取同一次查询的人数和结构摘要。不可用待恢复旧快照自证最新权限。缺少可信基准或撤权记录时保持隔离。

```sql
SELECT count(*) AS active_count,
       encode(digest(coalesce(string_agg(line, E'\n' ORDER BY member_id), ''), 'sha256'), 'hex') AS structural_digest
FROM (
  SELECT m.id AS member_id,
         jsonb_build_array(m.household_id, m.id, m.owner_id, m.role, h.owner_id)::text AS line
  FROM public.members m JOIN public.households h ON h.id = m.household_id
  WHERE m.left_at IS NULL
) bound;
```

### 2. 首次恢复

选择与原栈不同的空闲环回端口、新项目和唯一运行 ID。项目名使用 `mi-recovered-` 前缀，运行 ID 限 8 至 64 个小写字母、数字或连字符。以下示例在单独终端执行，先从独立备份记录核对所选密文摘要。只输入摘要和人数，不输入会话内容。

```bash
set -euo pipefail
umask 077
export MI_FT_STATE_DIR=/srv/mi-private
export MI_FT_CONTEXT="$(docker context show)"
run_suffix=$(node -p "require('crypto').randomBytes(8).toString('hex')")
export MI_FT_RUN_ID="restore-$run_suffix"
export MI_FT_RECOVERY_PROJECT="mi-recovered-$MI_FT_RUN_ID" MI_FT_RECOVERY_PORT=45511
read -rp '可信在册人数 ' MI_FT_ACTIVE_COUNT
read -rp '可信结构摘要 ' MI_FT_STRUCTURAL_DIGEST
export MI_FT_ACTIVE_COUNT MI_FT_STRUCTURAL_DIGEST
[[ "$MI_FT_ACTIVE_COUNT" =~ ^[0-9]+$ && "$MI_FT_STRUCTURAL_DIGEST" =~ ^[a-f0-9]{64}$ ]]
backup_dir=$(cat "$MI_FT_STATE_DIR/backup-encrypted-latest.txt")
sum=$(sha256sum < "$backup_dir/db.dump.enc")
MI_FT_BACKUP_SHA256=${sum%% *}
export MI_FT_BACKUP_SHA256
test "$MI_FT_BACKUP_SHA256" = "$(sed -n 's/^encrypted_sha256=//p' "$backup_dir/manifest.txt")"
read -rp '独立备份记录中的密文 SHA256 ' trusted_sha
test "$MI_FT_BACKUP_SHA256" = "$trusted_sha"
unset MI_FT_OLD_TOKEN_FILE
rc=0
bash scripts/ops.sh recover-new || rc=$?
printf 'run=%s project=%s exit=%s\n' "$MI_FT_RUN_ID" "$MI_FT_RECOVERY_PROJECT" "$rc"
```

首次会实算私有副本密文摘要，独立恢复校验后向新卷导入并补迁移。邀请码在首次绑定前轮换一次。原脚本使用 `compose run --rm` 移除一次性 init 容器，若现场禁止自动清理，先暂停并采用经审查的保留资源演练方案。本机独立演练已保留该容器。

本例未传旧令牌文件，预期退出 3。查看 `${MI_FT_EVIDENCE_DIR:-$MI_FT_STATE_DIR/evidence}/$MI_FT_RECOVERY_PROJECT-hardening.txt`，仅当其余 11 项通过、只缺 `run-bound-attestation` 和 `run-record-present` 且绑定文件存在时进入下一步。其他失败先隔离排查。也可在首次恢复前导出 `MI_FT_OLD_TOKEN_FILE` 为可信旧会话文件的绝对路径并省略上面的 unset，脚本会自动执行探针。

### 3. 探针与续验

保留上一步全部变量。仅使用受控、未过期且预期已撤销的原会话，文件位于私有目录，权限 600。探针仅访问核验过的本机环回端口，不跟随重定向。服务须就绪，受保护请求须返回 401 或 403。若活跃会话仍可访问，停止切流。

```bash
read -rp '已撤销会话文件的绝对路径 ' old_file
test -s "$old_file"
node scripts/restore-probe.mjs \
  --project "$MI_FT_RECOVERY_PROJECT" --port "$MI_FT_RECOVERY_PORT" \
  --run-id "$MI_FT_RUN_ID" --backup-sha256 "$MI_FT_BACKUP_SHA256" \
  --token-file "$old_file"
bash scripts/ops.sh recover-new --resume
bash scripts/ops.sh check
```

续验核对同一状态目录、context、项目、原卷、原数据库和 API 容器 ID、端口、运行 ID 及密文摘要。不得重建容器、替换绑定文件或重新指向其他备份。续验不重复导入或轮换邀请码。每轮加固输出会覆盖该项目的同名检查文件，需逐次另存脱敏结果。

证明须绑定本次上下文和会话指纹，检查时间不得早于本轮启动或晚于数据库当前时间。恰好 900 秒仍有效，超过 15 分钟失效。重复成功探针不会刷新时间或覆盖旧证明。已过期、绑定丢失或容器被替换时保留旧现场，使用新项目、新运行 ID、新端口和新卷从第 1 步重新核验。禁止手改时间、补行或复用旧证明。

仅在退出 0 且 13 项全部 PASS 后继续受控登录、跨家庭拒绝、物品与照片回读验证。脚本不切流。单次探针不能证明快照之后的全部撤权已生效，切换前仍需完成成员和会话对账，密钥轮换须另行批准。结束后退出专用终端，避免在原栈操作中带入恢复变量。

建议每日 02:15 本地时间自动备份，变更前额外备份。ops/backup.cron.example 提供专用用户示例，未安装到系统。保留 14 个日档、8 个周档、12 个月档，至少一份异机加密副本。每周检查最近成功时间和日志，每月异卷恢复，告警文件 alerts.log。旧档与恢复卷需按容量另行管理。按容量和保留要求单独审批清理。

本机演练记录见源码仓库 docs/evidence/2026-12-14 下的 i01-binding-independent.txt 与 i01-v17-independent.txt。后者使用重建的合成样本，真实历史备份仍需另验。
