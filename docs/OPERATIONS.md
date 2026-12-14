# 运行维护

从发布目录执行。每次新会话设定同一 MI_FT_STATE_DIR 和 Docker context。脚本使用运行时文件的项目名与端口。镜像切换通过独立 current-image 标记，不改写凭据。

|操作|命令|判定与异常处理|
|---|---|---|
|日常|bash scripts/ops.sh status 或 check|DB 与 API 健康，init 退出 0，REST 运行。检查磁盘及端口。|
|启动、停止、重启|bash scripts/ops.sh start、stop、restart 分别执行|先告知家庭，停止期间暂停写入，重启后复验相同记录和照片。|
|日志|bash scripts/ops.sh logs|仅最近 API 100 行，仍按私密处理。证据在私有状态目录 evidence，容器日志每个最多 3 × 10 MiB。|
|域名证书|node scripts/check-origin.mjs https://实际域名|证书临近 14 天则安排续期。检查完整链、DNS、时间及小程序后台。|
|更新|bash scripts/ops.sh update --image 已加载的新标签|先备份并异卷恢复。新旧镜像标签必须不同。先跑 init 再重建 API，校验镜像、状态与健康，失败尝试自动回退。无参数会构建新标签。|
|应用回退|bash scripts/ops.sh rollback|按 previous-image 恢复旧镜像，或显式传入已验证的兼容标签。检查健康与登录，保留数据卷。|
|加密恢复|见 BACKUP-RECOVERY.md（`recover-new` + `restore-probe.mjs` + `recover-new --resume`）|先独立核对 13 项加固与旧令牌拒绝证明，再决定切换。|

只允许向后兼容的数据库升级走镜像回退。不可逆更改先在新环境演练并取得批准。旧镜像缺少撤销或权限修复时，先关闭业务入口再回退，完成安全复核后才恢复访问。

## 常见异常

- 401 先核对手机时间、是否退出、登录是否过期。需重新发起 wx.login，不复用 code。403 检查当前身份映射及家庭成员资格，不按昵称补绑。
- 429 等待一分钟。反向代理前限速按来源，Fastify 还存在代理共用的分钟配额。登录和照片写入各 30，其余 1200，固定窗口交界可能出现短时突发。
- 502 排查微信上游、出网 DNS、时间、凭据与超时。只用新 code 重试，禁止打印上游完整 URL。503 检查 PostgreSQL、PostgREST、连接池和最新升级日志。
- 保存结果未知先刷新核对，支持幂等键时沿用原请求。照片 413/422 先缩小为 2 MiB 内 JPG/PNG。监测发现磁盘不足先暂停新写入与大批量导出，扩容或经批准归档。
- 禁止 down -v、prune、直接清卷或在线覆盖恢复。Nginx 另配宿主日志轮转，保留至少完整观察周期。

## 升级/回滚的身份核对（2026-12-13）

`update.sh` 与 `rollback.sh` 现在比对的是镜像不可变 ID 与容器实际镜像 ID，而不只是 tag：tag 可以被重标，ID 不会。

- 升级前：记录 `old_image_id`、`old_container_id`；旧镜像本地缺失或运行容器镜像与 tag 不符时拒绝升级（无法保证回退）。
- 升级后：记录 `new_image_id`；新旧 ID 相同视为空操作，同名不同 ID 视为重标覆盖回退身份，均拒绝。
- 回退前：复核旧镜像 ID 仍在且未被替换，否则要求人工介入而不是盲目切回。
- 证据：`$FT_STATE_DIR/evidence/image-identity.txt`（含 old/new 的 tag 与 ID、running、health、identity_changed）。
