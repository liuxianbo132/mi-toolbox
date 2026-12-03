# 本地后端迁移复核

2026-12-02 · Windows PowerShell 5.1 · PostgreSQL 17.12 · Node.js 24.18.0

**本机开发基线已恢复，虚构数据通过重启读回验证。** Fastify 健康检查返回 HTTP 200 和 {"ready":true}，实际 HTTP 已验证虚构家庭读写隔离。复验使用新建虚构数据目录，旧 PostgreSQL 实例在复验前后均离线。

## 分支与文件

- 进入任务时为 feat/backend-migration，HEAD 为 399a8c3d104fa561024b550e12276399c01a25f0。核验期间共享工作区出现检查点 ed73c657b6e77d23dca7150d7c7dfb66f4e74594（Checkpoint: backend migration working state (BE-001)）。该提交由本任务之外的操作产生。本任务未暂存、提交或推送。
- 进入时已有 6 个已跟踪文件改动：.gitignore、app.js、project.config.json、utils/cloud.js、utils/data-access.js、utils/workbuddy-data-access.js。另有 24 个未跟踪文件，包括 Compose 和 .dockerignore、四份既有 docs/briefs、六份 docs/migration、两份 scripts、七份 server 文件和三个本地适配文件。完整路径见 git diff --name-status 399a8c3。
- 本任务新增本报告，并修正 scripts/start-local-backend.ps1 的随机值生成。首次启动报 MethodNotFound，因为 PowerShell 5.1 没有脚本使用的静态 RNG 方法。改为实例 RNG 和 BitConverter，仍为四个独立的 32 字节随机值，原设置文件存在时继续复用。pages/、components/ 对 399a8c3 的 Git diff 为空。
- 对基线以来的 30 个已有变更文件扫描常见私钥、令牌、字面值密钥及数据库连接串格式，并静默匹配新旧两组实际本地随机值。只命中 Compose 和启动脚本中的 6 处变量插值连接模板，未匹配实际本地值或扫描模式内其他凭据。扫描仅记录路径、行号和模式。git check-ignore 确认 .env、.env.local 和 server/dist/index.js 被忽略。这项检查覆盖本次变更范围和指定模式。
- 2026-12-02 复核时，启动器将随机值保存在工作区外的 local-settings.json，另留下 init-password.txt。新目录的设置文件继承 CodexSandboxUsers 的读权限。后续安全检查点应审核设置文件的 ACL 和保留策略，避免将其或含密钥的环境导出纳入提交。四份既有 briefs 进入了检查点，外发前应人工审核其中的生产运维内容。

## PostgreSQL 初始化临时文件回归

2026-12-03 使用 Windows PowerShell 5.1 和便携 PostgreSQL 在两个独立的临时 State 复验。测试执行真实 `initdb.exe`，隔离监听查询并在启动服务前结束脚本。测试输出只记录断言结果和临时路径，凭据比对在内存中完成。

```powershell
$runtime = Join-Path $env:TEMP 'mi-backend-runtime'
./scripts/verify-local-init-password.ps1 `
  -PostgresBin (Join-Path $runtime 'package/native/bin') `
  -PostgrestExe (Join-Path $runtime 'postgrest/postgrest.exe')
```

| 检查 | 实测结果 |
| --- | --- |
| 新 State 初始化成功 | 到达服务启动边界，`data/PG_VERSION` 和 `local-settings.json` 存在，`init-password.txt` 已移除 |
| 非空数据目录导致初始化失败 | 启动器报告 PostgreSQL 初始化失败，`PG_VERSION` 未出现，临时文件内容仍与本次运行设置匹配 |
| 移开测试占位文件后重试并重跑 | 成功重试移除临时文件，重跑时该文件未重新生成，运行设置的 SHA-256 与失败后相同 |
| 现有回归 | `npm.cmd test` 和 `npm.cmd --prefix server run build` 均退出 0，静态检查通过 150 项 |

## 恢复与运行证据

首次 curl.exe 访问 127.0.0.1:3000 返回退出码 7，3000、45432、45433、45434 均无监听。旧 postgres.log 记录进程异常退出（0x40010004，日志中失败语句为 COMMIT），旧 postgrest.log 随后记录数据库断连和拒绝连接。日志能定位到数据库停止，触发进程异常的外部原因仍未查明。

在仓库根目录执行下列命令。已构建的 Fastify 和便携二进制运行在环回地址；当前开发库目录为 %LOCALAPPDATA%\mi-toolbox-local-backend-20261202。旧目录为 %LOCALAPPDATA%\mi-toolbox-local-backend。日后使用启动器前应该先确认固定端口归属，快速检查可用 Get-NetTCPConnection。

```powershell
$runtime = Join-Path $env:TEMP 'mi-backend-runtime'
$bin = Join-Path $runtime 'package/native/bin'
$rest = Join-Path $runtime 'postgrest/postgrest.exe'
$state = Join-Path $env:LOCALAPPDATA 'mi-toolbox-local-backend-20261202'
npm.cmd --prefix server run build
./scripts/start-local-backend.ps1 -PostgresBin $bin -PostgrestExe $rest -State $state
curl.exe -fsS -i http://127.0.0.1:3000/health
Get-NetTCPConnection -State Listen -LocalPort 3000,45432,45433,45434
```

本轮日志根路径为 C:\Users\Cl\AppData\Local\Temp\mi-backend-audit-da56f501。新服务进程日志位于 %LOCALAPPDATA%\mi-toolbox-local-backend-20261202 下的 postgres.log、postgrest.log、api.log、api-error.log。旧服务日志使用原目录下同名文件。

| 检查 | 结果 | 日志 |
| --- | --- | --- |
| npm.cmd --prefix server run build | 退出 0 | server-build.log |
| 启动器，指定新 State | 首次 PowerShell 5.1 失败。兼容修复后退出 0，Local database ready | startup-retry.log |
| curl.exe -fsS -i http://127.0.0.1:3000/health | 独立 shell 再查为 HTTP 200。四端口均监听 127.0.0.1，PostgREST 45434 /ready 也返回 HTTP 200 | health.log、listeners.log |
| npm.cmd test | 退出 0，静态检查 150/0，产品资产、会话、用药、库存、首页、导出、主题和动效回归通过 | npm-test.log |
| node scripts/verify-v3-postgres.mjs --native ./server/node_modules/pg 52986 | 退出 0。实际 PostgreSQL 双连接、迁移重跑、家庭进出、库存、用药幂等和并发校验通过 | verify-v3-postgres.log、fixture-postgres.log |
| node scripts/verify-v3-rest.mjs $rest ./server/node_modules/pg 52986 mi_v3_e30f00be19504e3dad81ac4fe1b2d5d7 | 退出 0。实际 PostgREST 和 SDK 覆盖家庭角色、旧过敏字段、物品编辑、表单写入、响应丢失重试和会话隔离 | verify-v3-rest.log |
| node scripts/verify-local-backend.mjs | 退出 0。实际 Fastify 覆盖无效 JWT、登录输入、A/B 跨户拒绝、入库、批次数量竞争保护、回收站、处方和剂量操作。保留虚构物品 ID 1、批次 ID 1 | verify-local-backend.log、persistence-before.json |
| Git 与敏感值检查 | git diff --check 退出 0，扫描结果见上 | worktree.txt、baseline-secret-scan-path-lines.log |

复跑两个 V3 脚本时，使用独立的临时 PostgreSQL 集群。先用便携 initdb.exe -D <新临时目录> -U mi_v3_test --auth=trust --encoding=UTF8 --no-locale，随后用 pg_ctl.exe 在 127.0.0.1 的空闲端口启动。以相同端口传给两个 Node 脚本，将第一个输出的 FIXTURE_DATABASE 值传给第二个，并把 $bin 加到 PATH。验收结束后本轮已正常停止这个临时测试实例，保留其文件；未调用带停库和复制流程的 verify-v3-native.ps1。开发服务使用的是另一实例。

## JWT、RLS 与开发身份

- [Fastify](../../server/src/index.ts) 在固定 audience mi-toolbox-local 下验签并检查时效、sub 和 authenticated 角色，对表和 RPC 使用白名单并转发原 Bearer。Compose 和 Windows 启动器均给 PostgREST 配置同一开发 JWT 密钥及 audience，数据库入口再验签。实际 HTTP 已核实无 token 和无效 token 返回 401。
- [初始化器](../../server/src/init.ts) 将 PostgREST 的事务 claims 中的 sub 映射为文本 auth.uid()，通过现有 SQL 应用 RLS、列权限和 RPC。mi_local_rest 为 NOINHERIT，通过 anon 或 authenticated 运行；初始化收回 anon 的表权限。业务租户约束来自 [基础 schema](../../sql/02-base-schema.sql)、[家庭及库存保护](../../sql/09-household-stock-integrity.sql) 和 [成员历史](../../sql/10-membership-history.sql) 的 USING/WITH CHECK 及活跃成员条件。网关验证以 B 对 A 的成员、物品和批次做跨户读取或写入，返回空结果或 RPC 拒绝。漏服任务使用独立 mi_local_job，只获得私有函数的应用授权。
- 开发登录要求 NODE_ENV=development 且 MI_ENABLE_DEV_LOGIN=1，仅接收 a/b，签发 12 小时 JWT。在带 Origin 的请求中返回 403。Origin 检查是浏览器请求约束，本机进程仍可调用该接口，服务隔离依赖环回绑定和虚构身份。小程序另要求独立测试 AppID、develop 和 devtools 才启用环回地址，本地会话使用单独存储键。[环境选择](../../utils/backend-environment.js) · [会话存储](../../utils/local-auth.js)
- 本轮通过代码审核确认 production 不注册开发登录路由。更细的签名有效但 audience 错误、过期 token、生产模式路由 404 和角色授权矩阵可补为独立回归。启动器根据端口是否监听跳过启动，未来可在复用端口前额外校验进程和数据目录归属。

## 本机持久化专项通过

2026-12-02，在仓库根目录执行 .\scripts\verify-local-persistence.ps1，最终自动运行退出码为 0。脚本确认目标为 %LOCALAPPDATA%\mi-toolbox-local-backend-20261202\data，监听为 127.0.0.1:45432，保存重启前的虚构家庭 A/B 快照，随后调用 pg_ctl restart -D <该目录> -m fast -w -t 30 -l <该实例的 postgres.log>。

| 验收项 | 结果 | 日志 |
| --- | --- | --- |
| PostgreSQL 停止并恢复 | pg_ctl restart 退出 0，记录正常关闭和启动，监听 PID 从 22516 变为 8000 | restart.log、restart-stdout.log、target-before.log、target-after.log、pid.log |
| PostgREST 和 Fastify 恢复 | 45434/ready 初次返回 HTTP 503，约 1 秒后重试为 200。3000/health 返回 HTTP 200 和 {"ready":true}。两个服务 PID 与重启前一致 | postgrest-ready.log、fastify-health.log |
| 虚构数据及隔离 | 重启前后探针均退出 0。A 读回物品 ID 1 和数量为 3 的批次，B 的两个结果均为空。两份快照 246 字节逐字节相同 | probe-before.log、probe-after.log、persistence-before.json、persistence-after.json、byte-compare.log、snapshot-hashes.log |
| 旧实例与访问范围 | 旧实例前后 pg_ctl status 都返回 3，其 PG_VERSION、postmaster.opts 和 postgres.log 的 SHA-256 前后一致。网络调用全部使用 127.0.0.1 | old-before-status.log、old-after-status.log、old-before-hashes.log、old-after-hashes.log |

最终运行的证据位于 C:\Users\Cl\AppData\Local\Temp\mi-backend-audit-da56f501\verify-persistence-20261202-210502-22360。快照 SHA-256 为 128F23823474F077E23405EB4C26C7B05BDBA66E272C247B36845373E019982F。

自动化调试共重启同一虚构实例三次。首次运行完成重启后，Windows 的 PostgreSQL 子进程继承了输出管道，PowerShell 因此挂起。补做只读验证通过后结束挂起的 PowerShell 宿主，执行会话返回 -1。第二次将输出直接写入日志，pg_ctl 报告数据库已恢复，PowerShell 5.1 未保留进程退出码，脚本按失败退出 1。最终版保留进程句柄以读取退出码，完整运行通过。前两次证据位于同一日志根目录下的 verify-persistence-20261202-210228-5464 和 verify-persistence-20261202-210435-20756。[复验脚本](../../scripts/verify-local-persistence.ps1)

较早的受控重启尝试在 Windows 执行工具启动前被以 blocked by policy 拒绝。当时只取得重启前证据，保留于同一证据根下的 restart-20261202-205739 目录。

## 检查点建议

本轮最小增量为 Windows 启动兼容修复和本报告。docs/migration/08-summary.md 尚缺，可以在合并验收结论时链接本报告，统一标记旧数据目录、Compose 命名卷重启和真机验证的状态。02-local-setup.md 的 Compose 示例仍使用较新的 PowerShell API，可补注 PowerShell 版本要求和显式 -State 的例子。Docker CLI 当前不可用，Compose 启动和命名卷持久化待验证。真机 HTTPS、真实微信身份、生产 WorkBuddy 和数据迁移在本次范围之外。Fastify 记录了现有的 disableRequestLogging 弃用告警，类型检查和本机 HTTP 未受影响。
