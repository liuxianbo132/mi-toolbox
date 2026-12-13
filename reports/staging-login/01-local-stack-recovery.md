# LOCAL 栈恢复尝试记录 — 2026-12-04

## 环境标识

- hostname: DESKTOP-B65HV5J（LOCAL 本机）
- 仓库: d:\Code\Project\mi-toolbox
- 分支: feat/backend-migration @ b479e099dfbae7a5eb1a0391e42cfd9c951b7dbb（与任务基线一致）
- 工作区: 仅 2 个未跟踪项（docs/migration/10-devtools-persistence.md、reports/），无已跟踪文件改动
- docker context: desktop-linux，Docker Server 29.10.1 可用

## 恢复前快照（2026-12-04）

| 端口 | 状态 | PID | 进程 |
| --- | --- | --- | --- |
| 3000 | 监听（僵死） | 3424 | node.exe |
| 45432 | 无监听（postgres 进程已消失） | — | — |
| 45433 | 监听（僵死） | 11768 | postgrest.exe |
| 45434 | 监听（僵死） | 11768 | postgrest.exe |

## 杀进程尝试（共 1 次初始 + 2 次重试，达上限停止）

| 尝试 | 方式 | 结果 |
| --- | --- | --- |
| 1 | `Stop-Process -Id 11768/3424 -Force`（沙箱内） | Access is denied |
| 2 | `Stop-Process -Id 11768/3424 -Force`（提权重试 1） | Access is denied |
| 3 | `taskkill /F /PID 11768 /PID 3424`（提权重试 2） | Access is denied（两个 PID 均失败） |

结论：两个僵死进程的属主为更高权限上下文（疑似管理员会话启动），当前会话（含提权重试）无法终止。

## 阻塞记录

**阻塞：LOCAL 栈无法在本会话恢复。** 原因：45432 无监听（postgres 进程消失），而占位 3000/45433/45434 的僵尸进程（PID 3424/11768）拒绝终止，`start-local-backend.ps1` 在端口占用检查处会报错退出，无法启动原 State `%LOCALAPPDATA%\mi-toolbox-local-backend-20261202`。

- 未再重试（已达 2 次上限）；未对原 State 做任何写操作，数据目录完好。
- 解除方法：需在管理员/原属主上下文执行 `Stop-Process -Id 11768,3424 -Force`，之后按 docs/migration/09-api-and-startup.md 标准命令启动即可。
- 影响范围：仅 LOCAL 栈恢复；本任务主体（STAGING 登录链路）使用独立 compose 环境与独立命名卷，不受此阻塞影响，已照常完成。
