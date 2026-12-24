# 小咪掌家记 V1.0｜第五轮整改与多 Agent 协同工作台报告

**报告日期：** 2026-12-24  
**任务编号：** `MI-V1-R5-20261224-01`  
**当前分支：** `feat/backend-migration`（基线提交 `5a25cc8` + 工作区变更未提交）  
**独立审查结论：** `CHANGES_REQUIRED`（**8 项 P0、6 项 P1、3 项 P2** — 暂缓正式发布，继续隔离环境整改）  

> **诚实声明：** 缺失真实证据的事项一律不标记为通过。已登录态 56 张业务页面截图当前仍为 **0/56**（旧证据中 56 张 PNG 实为 8 组重复哈希 / 未登录欢迎页）；本轮已完成协同工作台 MVP、隔离库验证、全量自动化验证、最新 Codex 独立只读审查及 SQL23 迁移登记阻断修复。

---

## 一、多 Agent 协同工作台（ImperialDesk 底层 MVP）

- **Web 入口（仅本机）**：`http://127.0.0.1:4170`（默认只读观察模式，手机/电脑响应式，无公网暴露）
- **计划任务自启**：`ImperialDesk-Workbench-MVP`（登录自启，后台无窗口运行）
- **核心模块（复用 `agent-engine/`，零外部 npm 依赖）**：
  - `agent-engine/engine.mjs`：10 态状态机（`QUEUED`/`RUNNING`/`WAITING_APPROVAL`/`BLOCKED`/`REVIEWING`/`CHANGES_REQUIRED`/`PASSED`/`FAILED`/`PAUSED`/`CANCELLED`）、`TASK.md`/`STATUS.json`/`events.jsonl`/`execution.log`/`RESULT.md` 全量归档、单工作区互斥锁、`approve`/`reject`/`pause`/`resume`/`cancel`。
  - `agent-engine/adapters/agy-developer.mjs`：官方 `agy.exe` (`1.6.4`) `--output-format stream-json` 适配器；检测权限拒绝/空输出/超时/退出码 0 无结果；不使用 `--dangerously-skip-permissions`。
  - `agent-engine/adapters/codex-reviewer.mjs`：`codex.exe` (`0.180.0-alpha.5.1`) `-s read-only --json` 只读审查适配器；记录流式 JSONL 事件与心跳，严格解析 `VERDICT:`。
  - `agent-engine/lib/utils.mjs`：日志脱敏、5MB 上限轮转、原子写、PID 存活检测、互斥锁。
  - `agent-engine/workbench-server.mjs`：轻量只读/可控 Web 管理界面（`--enable-control` 开启控制接口，含同源校验）。
- **常用命令**：
  - 状态查看：`node agent-engine/engine.mjs status --task-id MI-V1-R5-20261224-01`
  - 独立审查：`node agent-engine/engine.mjs review-only --task-id <id> --task-file <md>`
  - 工作台自测：`node agent-engine/test-workbench.mjs`（**5/5 PASS**，隔离临时仓库验证）
  - 启动 Web：`node agent-engine/workbench-server.mjs --port 4170`
- **本轮任务归档路径**：
  - 状态：`agent-engine/tasks/MI-V1-R5-20261224-01/STATUS.json`
  - 事件流：`agent-engine/tasks/MI-V1-R5-20261224-01/events.jsonl`（83 条结构化事件）
  - 执行日志：`agent-engine/tasks/MI-V1-R5-20261224-01/execution.log`
  - Codex 原始流：`agent-engine/tasks/MI-V1-R5-20261224-01/round-1/review-events.jsonl`
  - Codex 审查报告：`agent-engine/tasks/MI-V1-R5-20261224-01/round-1/codex-review.md`
  - Git Diff：`agent-engine/tasks/MI-V1-R5-20261224-01/round-1/git-diff.patch`
  - 测试报告：`agent-engine/tasks/MI-V1-R5-20261224-01/round-1/test-report.md`

---

## 二、本轮实证结果

| 检查项 | 结果 | 说明 |
|---|---|---|
| `node agent-engine/test-workbench.mjs` | **5/5 PASS** | 脱敏/解析、互斥锁、2 轮闭环、退出码 0 空输出判失败、`WAITING_APPROVAL` 审批流 |
| `npm run verify` | **EXIT 0** | 166 静态、17 素材、会话、库存、用药 6/6、首页/我的、主题、底栏 13 组对比度、P3/P4、`server tsc`、14 路由/7 组件/286 绑定、50/50 家庭接线、续期、47 CSV、6/6 加密往返 |
| `node scripts/verify-56-matrix.js` | **EXIT 0** | 56/56 接线、15/15 关怀对比度 ≥ `7:1`、P0 安全文案 |
| `node scripts/verify-codex-round2.js` | **EXIT 0** | 第二轮行为回归通过 |
| 隔离库 `mi-wechat-devtools-db-1` | **已验证** | `public.members`: `owner = 3`（无 `admin`）；`sql/21` 与 `sql/23` 事务干跑均返回 `OK` 并已 `ROLLBACK` |
| SQL 迁移登记（修复后） | **待复核** | 已将 `23-dose-reconfirm-audit` 登记至 `sql/migrations.json` 的 `excluded`（消除 Codex P0-01 静态阻断） |
| Codex R5 独立只读审查 | **`CHANGES_REQUIRED`** | 确认 8 项 P0、6 项 P1、3 项 P2（见原始 `codex-review.md`） |
| 已登录态 56 图业务截图 | **0/56 未通过** | 旧证据实为未登录欢迎页（8 组重复哈希）；`capture-56-matrix.mjs` 已加固路由/登录态/业务标识/黑白屏/重复哈希校验 |

---

## 三、Codex R5 发现的剩余阻塞项（下一轮优先闭环）

1. **P0-01（本轮已修静态登记）**：`sql/23-dose-reconfirm-audit.sql` 已登记到 `sql/migrations.json` 的 `excluded`，消除打包/初始化阻断。
2. **P0-02 用药规格/剂量/单位全链路缺失**：需同步补齐计划录入、任务卡片、确认反馈、历史与导出字段（缺失显示“剂量未登记”）。
3. **P0-03 更正后无法重新确认**：`missed → taken` 需前后端协同开放并纳入审计与过敏复核。
4. **P0-04 存量数据库提醒角色升级**：修改旧文件 `sql/21` 不会自动更新已初始化的存量库，需新增增量迁移文件。
5. **P0-05 弱网待核对队列防重与身份隔离**：需移除 `!e.userId` 兼容泄露、禁止静默吞掉存储错误、待核对时阻止重复确认。
6. **P0-06 过敏资料缺失与无匹配混淆**：需统一七种核对状态（计划页与用药页一致）。
7. **P0-07 提醒异常全流程一致性**：计划创建页需独立处理 `status.loadError`，消除部分短暂 Toast。
8. **P0-08 家庭敏感数据导出与过敏关联权限过宽**：需按 `owner` / `member` 做服务端最小权限控制。
9. **P1-06 已登录态 56 图重采**：需在隔离测试家庭真实登录后运行升级后的 `node scripts/capture-56-matrix.mjs <port>`。
10. **真机/环境待测**：320px 触控命中区、200% 大字、VoiceOver/TalkBack 读屏、纯蜂窝弱网、双设备并发、UU 断开/锁屏实测。

---

## 四、回滚与安全约束

- **工作区**：保留全部既有未提交改动，未执行 `git reset` / `git clean` / `git push`，未修改生产或真实家庭数据。
- **回滚协同工作台 Web 计划任务**：`Unregister-ScheduledTask -TaskName 'ImperialDesk-Workbench-MVP' -Confirm:$false`
- **回滚 `sql/migrations.json`**：`git checkout -- sql/migrations.json`
- **回滚 `capture-56-matrix.mjs`**：`git checkout -- scripts/capture-56-matrix.mjs`
- **桌面运维报告**：参见上一轮 Windows 远程连接与无人值守开发环境运维报告（`windows-remote-ops-report.md`）。
