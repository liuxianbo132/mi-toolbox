# 本地启动与使用

## Docker Compose

在仓库根目录打开 PowerShell，确认 Docker 引擎可用。在同一终端生成仅用于本地开发的随机值，再启动服务。下例保留当前终端已有的值，便于停止和再次启动。关闭终端后，需要重新载入自己保管的原值，特别是首次初始化时的数据库密码。

```powershell
$random = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
  foreach ($name in 'MI_DB_PASSWORD','MI_REST_PASSWORD','MI_JOBS_PASSWORD','MI_JWT_SECRET') {
    if (![Environment]::GetEnvironmentVariable($name, 'Process')) {
      $bytes = New-Object byte[] 32
      $random.GetBytes($bytes)
      $value = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
      [Environment]::SetEnvironmentVariable($name, $value, 'Process')
    }
  }
} finally {
  $random.Dispose()
}
docker compose up --build -d
docker compose ps
curl.exe --fail http://127.0.0.1:3000/health
```

使用 `docker compose stop` 停止，使用 `docker compose up -d` 恢复。PostgreSQL 使用 Compose 命名卷 pgdata，重启时沿用原卷及本地开发凭据。数据库和 PostgREST 只在容器网络监听，宿主机只映射 Fastify 的环回端口。

开发登录默认关闭，`POST /auth/development` 返回 404。仅在本机使用虚构家庭测试时，将当前终端的 `MI_COMPOSE_DEV_LOGIN` 显式设为 `1`，再执行 `docker compose up -d api` 应用设置。结束测试后把值设为 `0` 并再次执行同一命令。本机进程可以调用启用后的开发登录，请将环回端口留在本机使用。

并行验收时可通过 `docker compose -p <独立项目名> up --build -d` 创建独立命名卷和 API 镜像，并提前设置 `MI_COMPOSE_API_PORT` 为空闲端口。该变量只替换端口，宿主监听地址固定为 `127.0.0.1`。用同一终端运行 `node scripts/verify-local-backend.mjs` 可验证该端口的虚构数据读写。

### QA-005 实测记录

2026-12-03 使用 Docker Desktop 的 `desktop-linux` 引擎 29.10.1 和 Compose v5.8.1，在独立项目 `mi-qa005-0ab46cf7` 构建并启动。Fastify 仅发布 `127.0.0.1:53060`，数据库和 PostgREST 无宿主机端口。

| 验收项 | 结果 |
| --- | --- |
| 启动和开发登录 | `/health` 返回 HTTP 200 和 `{"ready":true}`。开发登录默认返回 404，显式开启返回 200，关闭后再次返回 404 |
| 虚构数据读写 | HTTP 探针通过入库、A/B 家庭隔离、库存更新、回收站和用药计划回归 |
| 命名卷持久化 | `docker compose restart db` 后容器启动时间变化，沿用 `mi-qa005-0ab46cf7_pgdata`。健康检查恢复，物品 ID 1、批次 ID 1、数量 3、使用记录 1 条、已取消用药计划 1 条与重启前一致 |
| 逻辑备份恢复 | 通过 `pg_dump -Fc` 备份数据库，在独立项目 `mi-qa005-0ab46cf7-restore` 的空数据库创建所需角色后，用 `pg_restore --exit-on-error --single-transaction` 恢复，上述记录与源库逐项一致。恢复使用无登录权限的占位角色，验证范围是数据库恢复和记录读回 |
| 本机交接 | 停止 QA 容器，保留源卷、恢复卷和备份。以 `mi-toolbox-local-backend-20261202` 恢复原生开发栈，`127.0.0.1:3000/health` 返回 HTTP 200 和 `{"ready":true}`。QA-007 可接续验证，旧 State 清理仍待单独授权 |

日志和备份存放于 `%TEMP%\mi-qa005-0ab46cf7`，分别为 `qa005.txt` 和 `mi_toolbox.dump`。备份大小 92,222 字节，SHA-256 为 `A8BF0E16DD7B379781C5EC0A68134668E1C1BE2618AD8F61D88C51D1ABC81BF2`。第一次启动验收因 PowerShell 的健康检查异常提前退出，停止的测试容器和卷保留于项目 `mi-qa005-bc59f330`。

## 本机备用方案

本机 Windows 开发栈使用 PostgreSQL 17.12 与 PostgREST 16.6 的便携二进制。复用已验收的虚构数据时，显式指定 `%LOCALAPPDATA%\mi-toolbox-local-backend-20261202`。

```powershell
npm --prefix server ci
npm --prefix server run build
$runtime = Join-Path $env:TEMP 'mi-backend-runtime'
./scripts/start-local-backend.ps1 `
  -PostgresBin (Join-Path $runtime 'package/native/bin') `
  -PostgrestExe (Join-Path $runtime 'postgrest/postgrest.exe') `
  -State (Join-Path $env:LOCALAPPDATA 'mi-toolbox-local-backend-20261202')
```

## 微信开发者工具

本轮验证目录是 `D:/Code/Project/mi-toolbox-local-backend`。在开发者工具导入该目录，使用开发版本和独立测试 AppID，API 地址为 `http://127.0.0.1:3000`。点击现有登录按钮进入虚构家庭 A。可用 `node scripts/verify-local-backend.mjs` 从实际 API 同时验证虚构家庭 A 与 B。独立预览从迁移分支复制页面、组件、资源和 JS 后生成。更新分支后，同步预览的变更文件再复测。
