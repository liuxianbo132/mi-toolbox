# RC6 部署手册

适用 Linux x86_64 自管宿主。当前仅 Windows Docker Desktop Linux 容器实测。目标机尚未部署。建议预留 4 核、8 GiB 内存、20 GiB 可用盘起步，另计留存备份和离线镜像。需要 Bash、Node.js 24、Docker Engine + Compose v2 或更高、curl、GNU coreutils、diff、tar、flock。受信任的专用管理员运行，Docker 权限等同宿主高权限。禁止在不同 Docker context 混用同一状态目录。

## 首次准备

仅在获准的新宿主部署。将同一交付目录中的 `rc6-final-20261214-r4.tgz`、`mi-images-rc6-20261214-r4.tar`、各自的 `.sha256` 文件、`image-ids.txt` 和 `DELIVERY.sha256` 放在一起。先从独立可信渠道核对 `DELIVERY.sha256` 自身的 SHA256，再在该目录运行以下 Bash 命令。任一校验失败应停止。已有同名异 ID 标签时另选隔离宿主，避免覆盖标签。

```bash
set -euo pipefail
umask 077
sha256sum -c DELIVERY.sha256
sha256sum -c rc6-final-20261214-r4.sha256
sha256sum -c mi-images-rc6-20261214-r4.sha256
export MI_FT_CONTEXT="$(docker context show)"
docker --context "$MI_FT_CONTEXT" info >/dev/null
while read -r tag expected; do
  if actual=$(docker --context "$MI_FT_CONTEXT" image inspect --format '{{.Id}}' "$tag" 2>/dev/null); then
    test "$actual" = "$expected"
  fi
done < image-ids.txt
docker --context "$MI_FT_CONTEXT" load -i mi-images-rc6-20261214-r4.tar
while read -r tag expected; do
  actual=$(docker --context "$MI_FT_CONTEXT" image inspect --format '{{.Id}}' "$tag")
  test "$actual" = "$expected"
done < image-ids.txt
mkdir -m 700 /srv/mi-current /srv/mi-private
tar -xzf rc6-final-20261214-r4.tgz -C /srv/mi-current
cd /srv/mi-current
sha256sum -c SHA256SUMS
export MI_FT_STATE_DIR=/srv/mi-private
export MI_FT_PROJECT=mi-family-trial-new MI_FT_API_PORT=45510
export MI_FT_API_IMAGE=mi-codex:rc6-20261214 MI_FT_OFFLINE=1
bash scripts/ops.sh deploy
bash scripts/ops.sh check
```

候选镜像 `mi-codex:rc6-20261214` 的本机 OCI 索引 ID 为 `sha256:28cfe4829ba68bb7bdace002ec7f579e185fd198a4d6e62ef767c6f30a5ad973`。依赖为 `postgres:17` 和 `postgrest/postgrest:v16.6`。本包按 Linux amd64 验证。若目标引擎只返回平台配置摘要、与 `image-ids.txt` 不同，暂停部署并核实存储后端和索引映射，勿跳过校验。只使用本机 Docker context。

恢复按 [备份恢复手册](BACKUP-RECOVERY.md) 从解压目录执行。镜像内 `/app/sql/drills/2026-12-13-restore-hardening.sql` 是旧副本，实际入口读取已校验的**宿主服务包**文件。不要从容器提取或单独执行。每个新运行目录至少另留一份完整密文的空间，另计两个恢复卷、索引和 WAL。续验必须保留原 API 和数据库容器，证明超过 15 分钟需重新隔离恢复。

默认首次部署在仓库外生成随机凭据，微信入口关闭。已有 runtime.env 会复用，存在同名容器或数据卷则拒绝部署。在线构建可省略 MI_FT_OFFLINE，需要提前具备 postgres:17 和 postgrest/postgrest:v16.6。Dockerfile 使用锁文件和 npm 镜像。以上命令不要求导出明文密码。不得将配置或 docker inspect 全量输出发往聊天。

## 真实参数

白名单打包器生成的 .env.example 只作字段说明，其中镜像标签是旧示例，不要复制为运行配置。由管理员批准后在私有目录的 runtime.env 填写，权限 600，目录 700，禁止提交。只接受每行 KEY=value，不能带引号、尾部注释或命令。数据库管理员、REST、任务、JWT、微信数据库与身份 HMAC 分别用独立的 32 随机字节小写十六进制值。已建立的数据库不可随意替换这些值。MI_WECHAT_LOGIN_ENABLED=1 时需要 MI_WECHAT_APP_ID、MI_WECHAT_APP_SECRET、MI_WECHAT_IDENTITY_HMAC_KEY、MI_WECHAT_DB_PASSWORD，建议 MI_WECHAT_TIMEOUT_MS=5000。配置后按 DATA-MIGRATION.md 完成映射，维护窗口执行 bash scripts/ops.sh restart。登录开关或 DB 角色配置错误应停止启动。正常状态为 /health 200、开发登录 404，只有 api 环回绑定。

## HTTPS 和小程序

仅开放经过授权的入口。家庭内网优先，使用受信任的真实域名和证书，内网 DNS 指向宿主，不能直连数据库。没有批准不配公网转发、隧道、额外安全组或证书。宿主 Nginx 在 http 块包含 ops/nginx.conf.example，替换两处 api.example.org、证书链和私钥路径、代理端口。私钥限管理员。nginx -t 通过后再在维护窗口加载。独立代理机不能直接使用宿主环回地址。出网需 DNS、时间同步及 api.weixin.qq.com:443。

依据[微信小程序网络说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)，管理员检查小程序后台 → 开发 → 开发设置 → 服务器域名 → request 合法域名，填写已备案的 HTTPS origin，建议默认 443，证书主机名一致且链完整。目前照片也走 wx.request，无独立 uploadFile、downloadFile、socket 依赖。微信服务端接口域名不用加到客户端。若入口由第三方托管，先记录当前权限和旧域名，联系官方确认，禁止直接解绑。

```bash
node scripts/check-origin.mjs https://实际域名
```

预期证书有效至少 14 天，依次 200、401、401、404。在正式仓库执行 node scripts/build-mini.mjs trial https://实际域名 新的仓库外目录。先核对 project.config.json 的 AppID 和 urlCheck=true，再用开发者工具导入新目录。在有发布授权时由管理员上传为体验版并指定体验成员。服务包不含小程序构建工具，需从正式仓库准备。模拟器构建仅供隔离的开发测试。

## 本地复现

Windows PowerShell 下用 Docker Desktop 的 Linux 引擎。开发编排 compose.yaml 需要进程级 MI_DB_PASSWORD、MI_REST_PASSWORD、MI_JOBS_PASSWORD、MI_JWT_SECRET，各自独立且符合上述格式。MI_COMPOSE_DEV_LOGIN=1、MI_COMPOSE_API_PORT=45617 仅用于隔离开发。新项目运行 docker compose -p mi-codex-新编号 up -d --build --wait。若地址池已满，指定新的不冲突子网覆盖文件，禁止清理旧网络或卷。家庭运维脚本在 Windows 通过 Git Bash 执行。

## 迁移登记与升级身份（2026-12-13 整改）

迁移入口只有一个来源：`sql/migrations.json`。

- `base`：仅在全新库执行（按数组顺序，不含 excluded 项）。
- `late`：全新库与已有库升级都执行，逐条以 `mi_local.initialized` 记版本，重复执行幂等空转（14–19）。
- `excluded`：每条写理由。`00-extensions`、`04-cron-jobs` 依赖 pg_cron 由宿主决定；`13-cron-reduce-frequency` 是文件头标注「当前不建议执行」的应急预案。

`server/src/init.ts` 启动时会扫描 `MI_SQL_DIR` 下所有 `NN-*.sql`，发现未登记文件立即抛错并中止（在连接数据库之前）；`scripts/package-server.mjs` 用同一份登记表校验，存在未登记 SQL 时拒绝打包，并把 `sql/migrations.json` 一并打进交付包。新增迁移必须同时出现在登记表里，否则打包与启动都会失败。

升级与回滚按不可变身份核对：`scripts/update.sh` 记录旧镜像 ID 与运行容器 ID，旧镜像缺失、运行镜像与 tag 不一致、新旧镜像 ID 相同（空操作）、同名重标（tag 不变但 ID 变化）都会被拒绝；回退前再核对旧镜像 ID 未被替换。实测记录写入 `$FT_STATE_DIR/evidence/image-identity.txt`。

### 结构漂移的处理（2026-12-13）

版本行缺失但迁移对象已存在，说明该库被手工改过或迁移半执行。单凭一个标志对象无法证明定义、策略、函数与授权完整，因此启动会**明确拒绝**并报 `Structure drift: migration N (name) has objects but no version row`，不做自动认领、也不写版本行。处理方式只有两条：从已验证备份恢复该库，或在隔离副本上按完整定义对账（表结构、策略、函数与授权逐项比对）后再决定是否修复。原库在结论出来前保持只读。
