# 家庭服务器试用运行手册

当前产物供本机验收和独立复核。目标机首轮保持微信开关关闭，API 仅发布到 `127.0.0.1`，数据库、PostgREST 和管理端口留在内部网络。

## 初装与核验

1. 获准操作目标机后，确认 Docker、Compose、Bash、Node、镜像和空闲环回端口可用。用专属项目名与仓库外状态目录，不与已有服务共用卷。Windows 采用 Git Bash，Docker Desktop 通常用 `desktop-linux` context。其他环境先检查实际 context 再设置 `MI_FT_CONTEXT`。
2. 设定 `MI_FT_STATE_DIR`、`MI_FT_EVIDENCE_DIR`、`MI_FT_PROJECT`、`MI_FT_API_PORT`、`MI_FT_API_IMAGE`，显式设定 `MI_WECHAT_LOGIN_ENABLED=0`，执行 `bash scripts/deploy.sh`。脚本首次在仓库外生成四项运行凭据。操作员应为该目录配置目标机访问权限，尤其是 Windows ACL。配置字段见 `.env.example`。
3. 运行 `bash scripts/healthcheck.sh`。确认健康检查 200，`POST /auth/development` 与 `POST /auth/wechat` 返回 404，实际宿主端口绑定只有 API 环回端口。合成环境可用 `node scripts/family-test-verify.mjs` 验证业务读写与家庭隔离。这个脚本会写入合成记录，仅在试用演练库运行。

## 升级与恢复

1. 停止测试写入，记录当前项目、镜像和卷。合成环境先运行 `bash scripts/backup.sh`，再以该备份的 `db.dump` 为参数运行 `bash scripts/restore.sh`。通过条件包括摘要、表计数和同一条合成物品指纹一致，且恢复目标使用独立卷。保留备份目录内的清单和计数文件。现有脚本的成功判据依赖合成标记，正式数据须在单独审批的备份流程中定义业务读回和加密恢复验收。
2. 保持登录关闭，运行 `bash scripts/update.sh --image <approved-local-image-tag>`。脚本先用候选镜像对当前项目执行初始化和迁移。迁移完成后切换 API，随后核对镜像、健康检查及版本 14 标记，按升级前保存的物品 ID 读回同一记录。
3. 应用故障时可执行 `bash scripts/rollback.sh <previous-image-tag>`，核对健康和业务读回。镜像回滚保留数据库迁移。若需恢复到升级前的数据状态，先将备份恢复到独立卷，复核记录与版本，再由审批方决定切换。保留原卷和故障现场。

## 微信启用门槛

经授权后，由操作员在仓库外注入 `MI_WECHAT_APP_ID`、`MI_WECHAT_APP_SECRET`、`MI_WECHAT_IDENTITY_HMAC_KEY`、`MI_WECHAT_DB_PASSWORD`。迁移使用该数据库口令配置专用角色，API 启用前验证配置及数据库连接。身份须逐条核准并关联原内部用户与家庭，未知身份返回 403。更换 HMAC 密钥需要先批准重关联方案。

目标机启用前还需独立验收加密备份与恢复、微信官方上游出站、合法 HTTPS 域名、普通成员真机登录及家庭隔离。小程序的家庭试用构建仍需接入此登录端点。此手册的操作步骤截至本轮只在开发机的合成环境验证。
