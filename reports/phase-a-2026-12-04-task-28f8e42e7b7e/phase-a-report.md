# 小咪工具箱 V3.1 阶段 A 开发交付

2026-12-04 北京时间 · `task_28f8e42e7b7e` · LOCAL · 待大内总管终审。

**建议阶段 A 通过，8/8 项本机复验通过，未发现遗留 P0/P1。** 原生栈已恢复，库存和用药核心回归、实际漏服调度、Compose 命名卷持久化与独立库恢复均通过。一次受控重启后读回了同一组既有 synthetic 数据。

## A-01～A-08 与证据索引

| 任务 | 结论 | 实测与证据 |
| --- | --- | --- |
| A-01 基线 | PASS | `feat/backend-migration` HEAD `b479e099dfbae7a5eb1a0391e42cfd9c951b7dbb`。开始时暂存区和已跟踪文件无差异，已有未跟踪 `docs/migration/10-devtools-persistence.md` 和 `reports/persistence-recheck/`。预览 13 个页面，236 个跟踪前端文件中 11 个哈希不同、28 个缺少，含 `utils/data-access.js` 和 `utils/local-api-client.js` 差异。历史文档说明预览由迁移分支复制生成，实际预览字节与当前 HEAD 有差异。见 [Git 初态](01-git-before.txt)、[预览差异](01-preview.txt)。 |
| A-02 503 根因 | PASS | 14:02 两端点 503，Fastify PID 3424、PostgREST PID 11768，45432 无监听。原生 PostgreSQL 在 12:27 多次出现 `0xC000013A`，启动恢复失败后退出。PostgREST 随后报 `PGRST000`、45432 连接被拒，Fastify 透传就绪失败。Windows 信号来源未证实。见 [请求与监听](02-before.txt)、[数据库状态与日志](02-state.txt)。 |
| A-03 恢复 | PASS | 用既有 `-State mi-toolbox-local-backend-20261202` 和启动器恢复 PostgreSQL 17.12。启动命令首次末尾探针仍报 503，PostgREST 通知监听处于 32 秒退避。14:04:29 重连，14:04:56 `3000/health` 和 `45434/ready` 均 200，原设置文件哈希一致。见 [离线快照](03-offline-snapshot.txt)、[启动输出](03-start.txt)、[启动后过渡状态](03-after-first-start.txt)、[健康恢复](03-healthy.txt)。 |
| A-04 读写与隔离 | PASS | Fastify 和直连 PostgREST 均拒绝缺失或无效 JWT（401），正常 A/B 令牌验证通过。Gateway 实写证实跨家庭读取和批次数量修改均不影响目标行，越权入库被拒。数据库角色无 superuser / BYPASSRLS，抽查三张表启用 RLS。见 [JWT](04-jwt.txt)、[HTTP 集成](05-native-gateway.txt)、[角色与 RLS](07-control-retry.txt)。 |
| A-05 核心业务 | PASS | 入库及首批次、消耗/CAS、用量记录、软删恢复、用药计划、打卡、取消和重复请求通过。独立 PostgreSQL/PostgREST 覆盖双连接并发、保存成功但响应丢失后的重试和剂量阈值边界。14:10:52 实际定时器将过期剂量 54 从 `pending` 改为 `missed`，已打卡剂量 55 保持 `taken`。见 [原生网关](05-native-gateway.txt)、[同一剂量前后读回](05-scheduler-status.txt)、[SQL 与真实 HTTP 集成](08-native-suite.txt)。 |
| A-06 Compose | PASS | Docker 29.10.1 / Compose 5.8.1。独立项目 `mi-phase-a-28f8e42e-b` 从当前仓库构建，API 仅绑定 `127.0.0.1:53128`，开发登录 404→200→404。重启 DB 后启动时间变化，沿用同名 `pgdata`，健康恢复。`pg_dump -Fc` 备份 92,212 字节，`pg_restore --exit-on-error --single-transaction` 导入独立卷。库存、批次、活动、计划、剂量五张表 JSON 在重启前、重启后、恢复后三份一致。恢复库采用 NOLOGIN 占位角色，本项覆盖数据库恢复和数据读回。首次运行因 Windows PowerShell 将 Docker 正常 stderr 当成终止错误而中断，完整重跑通过。见 [初始容器状态](06-docker-before.txt)、[首次记录](06-compose.txt)、[完整重跑及哈希](06-compose-retry.txt)。 |
| A-07 原生重启 | PASS | 已离线保全原数据目录，重启前对照既有 DevTools 测试记录。14:06 `pg_ctl restart` 退出 0，监听 PID `29404→23976`，Fastify 和 PostgREST PID 不变。健康 200 后第一个业务读曾返回 400，PostgREST 同窗口记录连接错误，连接池随后恢复。对同一重启执行只读复核，物品 `25`、批次 `26`、计划 `13` 的 3 个主键和 24 个字段一致，另一个 A/B 网关快照一致。旧 State 仍离线，校验文件哈希一致。见 [重启原始证据](07-restart-evidence/restart.log)、[首次业务读 400](07-restart-evidence/probe-after.log)、[PostgREST 恢复日志](07-postgrest-window.txt)、[字段与哈希比对](07-readback-recovered.txt)。 |
| A-08 交付 | PASS | `npm test` 和后端 `tsc` 均退出 0，独立 PostgreSQL/PostgREST 回归通过。见 [npm test](08-npm-test.txt)、[后端构建](08-build.txt)、[独立集成](08-native-suite.txt)、[交付状态](08-final-state.txt)。 |

## 交接与回退

- 本次仓库新增项仅为本报告目录中的脱敏日志、测试数据快照与复制到该目录的既有只读比对脚本。`tsc` 生成忽略的 `server/dist`。没有源码差异、暂存、commit 或 push。`docs/collaboration/`、`docs/testing/` 现场不存在。已阅读 `docs/migration/` 与既有持久化交接，本报告补齐其 Docker 不可用、DevTools 同批重启待证的旧记录。
- 原生备份保留于 `%LOCALAPPDATA%\mi-phase-a-task-28f8e42e7b7e\native-offline-data.tar`。在确认 45432 空闲和同一 State 离线时创建，校验了归档目录及 SHA-256。便携原生 bin 缺少 `psql` / `pg_dump`，原生保全使用离线物理快照；逻辑备份和恢复由 Compose 单独实测。故障回退时保留原目录，将备份恢复到隔离目录核验后再决定切换。Compose 本轮容器已停，卷与 `%LOCALAPPDATA%\mi-phase-a-compose-task-28f8e42e7b7e\compose.dump` 保留。原生合成栈供后续本机复核，保留本轮新写的虚构记录。
- 维护期业务探针需等连接池恢复。`/health` 先转绿的短窗口已留证。Windows 异常退出的信号来源待用事件和进程生命周期证据归因。预览目录存在差异，真机验收需固定构建来源。
- 本机 JWT 复验包含缺失、无效和正常签发，签名有效但已过期或 audience 不匹配的负向用例仍待后续补测。真实微信登录、独立 HTTPS、真实家庭邀请、13 页真机、相机/扫码、生产迁移与外部发布均未执行。交付后等待大内总管终审。
