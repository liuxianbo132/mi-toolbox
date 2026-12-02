# 本地启动与使用

## Docker Compose

在仓库根目录打开 PowerShell，确认 Docker 引擎可用。在同一终端生成仅用于本地开发的随机值，再启动服务。下例保留当前终端已有的值，便于停止和再次启动。关闭终端后，需要重新载入自己保管的原值，特别是首次初始化时的数据库密码。

```powershell
foreach ($name in 'MI_DB_PASSWORD','MI_REST_PASSWORD','MI_JOBS_PASSWORD','MI_JWT_SECRET') {
  if (![Environment]::GetEnvironmentVariable($name, 'Process')) {
    $value = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
    [Environment]::SetEnvironmentVariable($name, $value, 'Process')
  }
}
docker compose up --build -d
docker compose ps
curl.exe --fail http://127.0.0.1:3000/health
```

使用 `docker compose stop` 停止，使用 `docker compose up -d` 恢复。PostgreSQL 使用 Compose 命名卷 pgdata，重启时沿用原卷及本地开发凭据。数据库和 PostgREST 只在容器网络监听，宿主机只映射 Fastify 的环回端口。

## 本机备用方案

本轮 Windows 验收使用 PostgreSQL 17.12 与 PostgREST 16.6 的便携二进制。数据库状态、日志和本地随机凭据位于用户的 LocalAppData 下 mi-toolbox-local-backend 目录。先构建，再启动。

```powershell
npm --prefix server ci
npm --prefix server run build
./scripts/start-local-backend.ps1 -PostgresBin '<PostgreSQL bin>' -PostgrestExe '<postgrest.exe>'
```

## 微信开发者工具

本轮验证目录是 `D:/Code/Project/mi-toolbox-local-backend`。在开发者工具导入该目录，使用开发版本和独立测试 AppID，API 地址为 `http://127.0.0.1:3000`。点击现有登录按钮进入虚构家庭 A。可用 `node scripts/verify-local-backend.mjs` 从实际 API 同时验证虚构家庭 A 与 B。独立预览从迁移分支复制页面、组件、资源和 JS 后生成。更新分支后，同步预览的变更文件再复测。
