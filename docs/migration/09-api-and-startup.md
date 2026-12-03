# 接口契约与本地启动参考

BE-004 · 2026-12-02 · 分支 feat/backend-migration · 基线 commit ed73c65（Checkpoint: backend migration working state (BE-001)）。本文描述本机环回上的稳定测试基线，不涉及真实或生产数据。

## 端口

| 端口 | 服务 | 说明 |
| --- | --- | --- |
| 3000 | Fastify API | 唯一业务入口，绑定 127.0.0.1，供小程序开发工具与本地脚本调用 |
| 45432 | PostgreSQL 17.12 | 只绑定 127.0.0.1，数据目录由启动脚本的 -State 决定 |
| 45433 | PostgREST 16.6 | 只绑定 127.0.0.1，供 Fastify 转发与本地诊断，不作为业务入口 |
| 45434 | PostgREST admin | 就绪探针 /ready 与运维统计 |

## Fastify 端点

| 端点 | 方法 | 认证 | 用途 |
| --- | --- | --- | --- |
| /health | GET | 无 | 健康检查，PostgREST 就绪时返回 200 `{"ready":true}`，否则 503 `{"ready":false}` |
| /auth/development | POST | 无 | 开发登录，见下文虚构测试账号 |
| /data/{table} | GET、POST、PATCH、DELETE | Bearer JWT | 表读写，仅白名单表可用，转发 PostgREST 查询参数 |
| /data/rpc/{function} | POST | Bearer JWT | 业务事务函数，仅白名单 RPC 可用 |

表白名单：households、members、items、batches、locations、records、allergies、drug_allergy_links、medication_plans、medication_doses。RPC 白名单：create_household、join_household、leave_household、remove_member、create_stock_atomic、set_stock_deleted、purge_stock_deleted、save_med_plan_atomic、transition_dose、cancel_plan_atomic。白名单外的资源返回 404 `UNKNOWN_RESOURCE`。

认证方式：`Authorization: Bearer <JWT>`，固定 audience `mi-toolbox-local`，签入 sub 与 role=authenticated，有效期 12 小时。Fastify 验签后原样转发 Bearer 到 PostgREST，数据库入口二次验签，RLS 按 sub 隔离家庭数据。缺少或无效 token 返回 401 `AUTH_REQUIRED`。

## 虚构测试账号

初始化器创建两户虚构家庭用于本地测试，无任何真实用户数据：

| 账号 | 用户 ID | 用户名 | 家庭 |
| --- | --- | --- | --- |
| a | mi-local-a | 本地测试成员 A | 本地测试家庭 A |
| b | mi-local-b | 本地测试成员 B | 本地测试家庭 B |

登录示例（仅本地开发工具）：

```sh
curl.exe -fsS -X POST http://127.0.0.1:3000/auth/development -H "content-type: application/json" -d "{\"account\":\"a\"}"
```

返回 accessToken、用户信息与过期时间。开发登录只在 `NODE_ENV=development` 且 `MI_ENABLE_DEV_LOGIN=1` 时注册，生产模式不存在该路由；带 Origin 的请求返回 403，非 JSON 请求返回 403，非法账号返回 400。两个账号之间经 RLS 隔离，A 的数据对 B 不可见，可用 `node scripts/verify-local-backend.mjs` 一键验证。

## PostgREST 用法

业务访问一律走 Fastify 3000 网关；直连 45433 仅用于诊断。45433 根路径返回 OpenAPI 描述，45434 `/ready` 返回就绪状态。匿名角色无任何表权限，直连 45433 且不带 JWT 时查询返回空，这是预期行为。

经网关的 PostgREST 查询参数原样透传：

```
GET /data/items?select=id,name&order=id.desc&limit=10
GET /data/batches?item_id=eq.1&select=id,quantity
```

写入经网关时自动附加 `Prefer: return=representation`；RPC 请求体即函数参数对象。更多参数语法见 PostgREST 官方文档或 45433 根路径的自描述。

## 健康检查

```sh
curl.exe -fsS -i http://127.0.0.1:3000/health
curl.exe -fsS http://127.0.0.1:45434/ready
```

Fastify /health 内部以 2.5 秒超时探测 45434 /ready：200 且 `{"ready":true}` 表示整条链路（Fastify → PostgREST → PostgreSQL）可用；503 表示 PostgREST 或数据库未就绪。启动脚本最后一步即执行该检查，失败时抛出并指向 State 目录下的日志（postgres.log、postgrest.log、api.log、api-error.log）。

## 启动说明

完整流程见[本地启动与使用](02-local-setup.md)与本机验收记录[本地后端迁移复核](05-tests.md)。本机当前运行方式：

```powershell
npm.cmd --prefix server run build
$runtime = Join-Path $env:TEMP 'mi-backend-runtime'
./scripts/start-local-backend.ps1 `
  -PostgresBin (Join-Path $runtime 'package/native/bin') `
  -PostgrestExe (Join-Path $runtime 'postgrest/postgrest.exe') `
  -State (Join-Path $env:LOCALAPPDATA 'mi-toolbox-local-backend-20261202')
```

注意事项：

- `-State` 决定数据目录与全部本地凭据（local-settings.json），重跑时必须传相同的 `-State`。当前活动 State 为 `%LOCALAPPDATA%\mi-toolbox-local-backend-20261202`，旧目录 `%LOCALAPPDATA%\mi-toolbox-local-backend` 保持离线。
- 新 State 首次运行 `initdb` 时使用临时的 `init-password.txt`。`initdb` 成功退出后，启动器在启动 PostgreSQL 前移除此文件。`initdb` 失败时保留该文件和 `local-settings.json` 供重试。已初始化 State 沿用现有设置，历史遗留文件需要单独处理。
- 启动脚本核对 `127.0.0.1:45432` 的监听进程和请求 State 的 `data/postmaster.pid`。同 State 重跑会幂等重放初始化。端口被其他 State 或程序占用时，脚本在创建 State、配置或日志之前报错，退出后也不会执行 PostgREST、Fastify 或健康检查步骤。
- 首次启动前确认四个端口空闲：`Get-NetTCPConnection -State Listen -LocalPort 3000,45432,45433,45434`。

### BE-004 启动回归

在上面的虚构数据测试栈运行时，从仓库根目录执行以下检查。随机路径用于验证冲突请求退出后没有创建 State，端口快照用于验证现有服务未重启。

```powershell
function Get-LocalListenerSnapshot {
  (Get-NetTCPConnection -State Listen -LocalPort 3000,45432,45433,45434 |
    Sort-Object LocalPort,LocalAddress,OwningProcess |
    ForEach-Object { "$($_.LocalAddress):$($_.LocalPort)=$($_.OwningProcess)" }) -join ','
}
$before = Get-LocalListenerSnapshot
$otherState = Join-Path $env:TEMP ('mi-toolbox-state-conflict-' + [Guid]::NewGuid())
$message = try {
  ./scripts/start-local-backend.ps1 `
    -PostgresBin (Join-Path $runtime 'package/native/bin') `
    -PostgrestExe (Join-Path $runtime 'postgrest/postgrest.exe') `
    -State $otherState
} catch { $_.Exception.Message }
if ($message -notlike '*Port 45432 is occupied*' -or
    (Test-Path -LiteralPath $otherState) -or (Get-LocalListenerSnapshot) -cne $before) {
  throw 'BE-004 State conflict regression failed'
}
```

本机实测拒绝了随机 State，未创建目录，四个监听的 PID 均保持一致。用原虚构 State 连续重跑两次，两次均输出 `Local database ready` 和 `{"ready":true}`，监听 PID 与 `local-settings.json` 的 SHA-256 保持一致。

## 便携运行时的位置与风险

PostgreSQL 与 PostgREST 的便携二进制位于临时目录 `%TEMP%\mi-backend-runtime`（本机为 `C:\Users\Cl\AppData\Local\Temp\mi-backend-runtime`），内含 embedded-postgres 17.12 压缩包（解包后为 `package\native\bin`）与 `postgrest\postgrest.exe`。

风险：Temp 目录随时可能被 Windows 磁盘清理、存储感知或清理工具删除。运行中的服务不受影响，但一旦进程退出便无法按原路径再次启动；数据库本身安全（数据在 `%LOCALAPPDATA%` 下的 State 目录），损失的只是可重新下载的二进制。

建议的迁移方案（本任务未执行，需另行安排）：

1. 停止当前本地栈（按常规授权流程），确认 45432/45433/3000 无监听。
2. 选择持久目录，例如 `%LOCALAPPDATA%\mi-toolbox-runtime` 或独立数据盘的固定路径，将 runtime 目录整体复制过去，或按 02-local-setup.md 重新下载解包。
3. 启动命令改传新路径的 `-PostgresBin` 与 `-PostgrestExe`，更新本文与 02-local-setup.md 的示例。
4. 不在服务运行期间直接移动共享目录，避免正在运行的 postgres.exe、postgrest.exe 失去工作路径；确认新路径可用后再清理 Temp 下的旧目录。
