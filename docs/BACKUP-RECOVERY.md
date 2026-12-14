# 备份、恢复与取证

在发布目录设置 MI_FT_STATE_DIR 指向私有目录。备份与版本包保存在不同介质。runtime.env、backup.key、身份 HMAC、域名证书和历史映射由管理员另存加密保险库，单独校验可取回。丢失旧备份密钥不能靠新密钥恢复。记录 RELEASE、SHA256SUMS、镜像 ID 和覆盖配置。用户导出的 CSV/JSON 不能代替数据库备份。

1. 执行 bash scripts/ops.sh backup-encrypted。pg_dump -Fc 后管道加密 AES-256-GCM，密文、摘要、计数、物品指纹、身份指纹及版本位于状态目录 backups/ 下。探针在无网络的 tmpfs 内恢复快照，成功后停止，再原子更新 backup-encrypted-latest.txt。数据库包含照片。明文不写独立 dump 文件。解密上限 512 MiB，超限拒绝，需要更大容量时先重新设计和演练。探针内存盘 1536 MiB，提前监测容量。
2. 执行 bash scripts/ops.sh restore-encrypted 或追加指定 db.dump.enc 路径。核对密文、GCM、明文摘要、表计数、权限、身份及关键记录，创建全新隔离卷。检查 evidence/restore-enc-*/restore.txt。成功指针 restore-encrypted-latest.txt。失败退出非零，不能以某一条 PASS 判断完整成功。恢复卷含明文业务数据，必须放在加密宿主磁盘上并限制 Docker 权限。
3. 需要实际 API 时，在独立子 shell 运行以下命令。新项目名、端口及必要的子网必须未被占用。若异机恢复，先由管理员在仓库外恢复原配置、密钥、完整备份目录与指向该目录的备份指针，确认镜像版本。不得覆盖正在运行的状态目录。

```bash
(
  export MI_FT_RECOVERY_PROJECT=mi-recovered-review01 MI_FT_RECOVERY_PORT=45511
  bash scripts/ops.sh recover-new
  bash scripts/ops.sh check
)
```

额外执行一次受控登录、跨家庭拒绝、已知物品和照片回读。脚本不切流，恢复项目共用原配置，仅用于隔离复核。正式切换需重新核对访问权限、旧凭据及未过期会话，必要时经批准轮换 JWT。若有差异，保留快照与原卷，记录错误阶段。通过后由管理员决定是否切流。停止复核实例需在同一恢复环境变量下运行 ops.sh stop。

建议每日 02:15 本地时间自动备份，变更前额外备份。ops/backup.cron.example 提供专用用户示例，未安装到系统。保留 14 个日档、8 个周档、12 个月档，至少一份异机加密副本。每周检查最近成功时间和日志，每月异卷恢复，告警文件 alerts.log。未自动清理任何旧档或测试卷。按容量和保留要求单独审批清理。

本机实证见 docs/evidence/2026-12-12 中 recovery5.txt、restore-encrypted-counts.txt、lifecycle.txt、permissions.json、integration.json。含数据的恢复与正式配置空库启服是两轮不同测试。

## 切流前加固（2026-12-13 新增）

旧快照会把“快照之后才发生的撤权与邀请码轮换”一起抹掉：被移除的成员会在恢复后重新获得访问，旧邀请码也会复活。因此恢复到隔离栈之后、切换流量之前必须执行 `sql/drills/2026-12-13-restore-hardening.sql`：

1. 依赖自检：缺 `public.rotate_invite_code` 直接中止（避免空库导致假通过）。
2. 轮换全部家庭邀请码，使快照里的旧码在切流后一律失效。
3. 断言邀请码唯一非空、每个家庭恰有一个在册户主且与 `households.owner_id` 一致、没有账号同时持有多个在册身份。
4. 输出历史离开成员数与撤销会话数，仅作对账；出现任何 `FAIL` 行必须停止切流。

`scripts/recover-new.sh` 已接入：恢复完成后先执行一次 `init` 应用快照之后新增的迁移，再跑上述加固脚本，`FAIL` 或缺少 `PASS invite-unique` / `PASS owners-consistent` 时以退出码 3 拒绝切流，并把输出留到 `$FT_EVIDENCE_DIR/<project>-hardening.txt`。

**会话失效的边界**：本机演练见 `docs/evidence/2026-12-13/g01-p1-hardening.txt`（3 个家庭、4 个成员，三项断言通过）。恢复旧快照会丢失快照之后的 `mi_local.revoked_sessions` 记录，脚本无法凭空重建这些撤销；切流时的正确做法是由所有者批准后轮换 JWT 密钥，使全部旧会话失效。未获批准前不得自行改密钥。

## 结构绑定对账与会话探针（2026-12-13 强化）

- 对账摘要改为结构绑定：每名在册成员一行 `household_id|owner_id|role|households.owner_id`，按字典序拼接后取 sha256，随 `MI_FT_STRUCTURAL_DIGEST` 传入。人数相同但换家庭、换角色、换户主都会改变摘要，不能靠“人数一致”过关。
- 仅“撤销表存在”不再算通过：新增 `mi_local.restore_attestation`（sql/19），切流前必须有一次独立的拒绝探针结果（`rejected_probe_count >= 1` 且有方法说明），加固脚本以 `PASS session-probe-attested` 为准。

## 结构摘要 v2 与运行级会话证明（2026-12-13）

结构摘要纳入成员 id，避免分隔符与排序歧义：

```sql
SELECT encode(digest(coalesce(string_agg(line, E'\n' ORDER BY member_id), ''), 'sha256'), 'hex')
FROM (
  SELECT m.id AS member_id,
         jsonb_build_array(m.household_id, m.id, m.owner_id, m.role, h.owner_id)::text AS line
  FROM public.members m JOIN public.households h ON h.id = m.household_id
  WHERE m.left_at IS NULL
) bound;
```

该命令与 `scripts/test-reconciliation-model.mjs` 同源（后者按同样 jsonb 文本格式建模），并作为 `MI_FT_STRUCTURAL_DIGEST` 传入恢复加固。

会话证明必须绑定本轮：`mi_local.restore_attestation` 的主键是 `run_id`，行内绑定 `target`、`backup_sha256`、`session_fingerprint`。加固脚本只认三者同时匹配、`service_ready=true` 且 `rejected_probe_count>=1` 的记录；历史行、空证明、服务未就绪都不算通过。

探针用法（恢复栈起来后执行，可重复执行/续验）：

```bash
# 1) 独立运行恢复后旧令牌拒绝探针（需传入与恢复栈一致的 MI_FT_STATE_DIR 校验 binding.json）
MI_FT_STATE_DIR=<state-dir> MI_FT_CONTEXT=desktop-linux node scripts/restore-probe.mjs \
  --project <recovery-project> --port <recovery-port> \
  --run-id <run> --backup-sha256 <sha256> --token-file <旧令牌文件>

# 2) 使用 --resume 续验入口重跑加固检查（校验原卷与容器存在、不覆盖数据、全部 13 项 PASS 后退出 0）
MI_FT_RECOVERY_PROJECT=<recovery-project> MI_FT_RECOVERY_PORT=<recovery-port> \
  MI_FT_STRUCTURAL_DIGEST=<digest-v2> MI_FT_ACTIVE_COUNT=<count> \
  MI_FT_RUN_ID=<run> MI_FT_BACKUP_SHA256=<sha256> \
  bash scripts/ops.sh recover-new --resume
```

若首次执行 `recover-new` 时即持有已失效旧令牌文件，也可传入 `MI_FT_OLD_TOKEN_FILE=<旧令牌文件>` 由脚本自动串联探针。步骤固定为：先 `GET /health` 必须 `{"ready":true}`，再用旧令牌请求受保护接口必须 401/403；任一不满足即非零退出且不写记录。缺可信输入时加固脚本仍会 `FAIL run-bound-attestation`，`recover-new.sh` 以退出码 3 拒绝切流并打印上述两步续验命令。完整演练实测见 `docs/evidence/2026-12-14/i01-recover-resume-drill.txt`（7/7 PASS，RTO 43.9s，含反向未失效令牌拒绝、正向 `--resume` 13/13 通过、单次轮换保证及照片 SHA-256 字节回读）。
