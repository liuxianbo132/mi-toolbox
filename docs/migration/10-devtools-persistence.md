# 手册 11.1 第 3 条 · 开发者工具写入与重启持久化

2026-12-03，`feat/backend-migration`，基线 `b479e099dfbae7a5eb1a0391e42cfd9c951b7dbb`。

**验收结论为阻塞。** 微信开发者工具的真实写入及关联已验证。执行工具拒绝运行包含预检和受控 PostgreSQL 重启的 PowerShell 命令，返回 `CreateProcess … rejected: blocked by policy`。整条命令在进程创建前被拒绝，本轮未执行数据库重启。

## 写入来源与证据

QA-007 的原始 `qa007-run.log` 记录了物品 20、计划 12，未记录首批次 ID。原驱动通过可能重复的物品名匹配计划。为建立唯一关联，本轮从上述 commit 导出临时工作副本，通过隔离测试 AppID `wx4703afcc8d89627f` 在 `develop`、`devtools` 条件下运行，自动化连接为 `127.0.0.1:9422`，真实 API 为 `127.0.0.1:3000`。

自动化用输入组件和现有表单事件处理器填值，并实际点击 `item-form` 和 `plan-form` 的保存按钮。独立 API 探针使用虚构账号 A 查询业务数据。保存前同名物品查询为空，保存物品后查到首批次，保存计划前该物品的计划查询为空。第一次表单自动化调用在保存前报错，后续改用开发者工具执行表单事件处理器后保存成功。

| 对象 | 真实 API 返回 |
| --- | --- |
| 物品 | ID `25`，唯一名称 `Criterion3-5be5e49d`，药品类 |
| 首批次 | ID `26`，`item_id=25`，该物品只有这一条批次，数量 `7`，有效期 `2030-06-30` |
| 用药计划 | ID `13`，`item_id=25` |

原始证据在 `%TEMP%\mi-criterion3-5be5e49d\evidence`。`ui-retry.log` 依次记录查无同名物品、隔离环境校验、保存物品和首批次、保存计划。`ui-provenance.json` 记录三个 ID 和运行环境。`item-form-before-save.png` 与 `plan-form-before-save.png` 是保存前截图，`driver.cjs` 是自动化和 API 探针。

## 分项状态

| 条件 | 结论 |
| --- | --- |
| 开发者工具写入同一物品、首批次、用药计划，真实 API 核对三条 ID 和关联 | 通过 |
| 监听 PID 与活动 State `postmaster.pid` 对照，旧 State 离线见证 | 本轮初始查询见 `127.0.0.1:45432` 监听 PID `960`，`3000/health` 返回 `{"ready":true}`。完整对照和旧 State 状态检查在被拒命令内，未执行 |
| 重启前生成三条记录的规范化字段快照 | 未执行。已有 UI 写入查询证据 |
| 一次受控重启，确认 PostgreSQL PID 变化、两个健康端点恢复 | 执行工具策略在启动 PowerShell 前拒绝命令 |
| 重启后从真实 API 读取同一组 ID 并逐字段比对 | 未执行 |
