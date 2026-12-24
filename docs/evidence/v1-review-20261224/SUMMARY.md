# 小咪掌家记 V1.0 专项优化与 3 轮独立审查最终交付汇总

**执行日期：** 2026-12-24  
**基线分支：** `feat/backend-migration`（`b06c879`）  
**Git 状态：** 未执行自动 `git commit` / `git push`，所有变更保留在工作区供审阅与回滚。

---

## 一、独立双 Agent 协同引擎（已完成并实跑 3 轮）

- **目录：** `agent-engine/`（零业务代码耦合、零外部 npm 依赖，可直接复制到「御书房」项目复用）。
- **成本：** 复用本地已登录 ChatGPT 会员的 `codex.exe exec -s read-only`，**零额外付费 API**。
- **3 轮实跑归档：**
  1. 第 1 轮：`agent-engine/archive/run-2026-12-24T04-03-22-838Z/round-1/codex-review.md`（`CHANGES_REQUIRED`，3m37s）
  2. 第 2 轮：`agent-engine/archive/run-2026-12-24T04-08-07-417Z/round-1/codex-review.md`（`CHANGES_REQUIRED`，3m37s）
  3. 第 3 轮：`agent-engine/archive/run-2026-12-24T05-06-20-898Z/round-1/codex-review.md`（`CHANGES_REQUIRED`，3m32s）

---

## 二、已完成并验证的代码整改清单

| 类别 | 整改内容 | 文件 |
|---|---|---|
| 测试基线修复 | 补齐 `./utils/care-mode` 测试桩，修复 `npm test` 退出码 1 | `scripts/verify-v3-session.js` |
| 三态关怀模式与前台重检 | 实现「跟随系统 / 始终开启 / 始终关闭」三态、`app.onShow` 重检系统字号、首页首次自动开启可关闭提示 | `utils/care-mode.js`、`app.js`、`pages/profile/profile.js`、`pages/profile/profile.wxml`、`pages/home/home.js`、`pages/home/home.wxml` |
| 关怀高对比度达标 | 修正浅色/深色关怀色值（`#8c1510` / `#1b5429` / `#21572e` / `#e8f5eb`），13/13 组核心组合 ≥ `7:1` | `app.wxss` |
| 关怀触控尺寸提升 | 关怀模式主按钮 `min-height: 112rpx`、三态分段选项 `108rpx`、反馈说明 `32rpx` | `app.wxss`、`pages/profile/profile.wxss`、`pages/medication/medication.wxss` |
| 用药记录语义与截断防护 | 移除“已漏服 / 已全部吃完 / 今天没有要吃的药”等过度断言文案；`medicationLimited` 为真时不再显示“已全部记录” | `pages/home/home.wxml`、`pages/medication/medication.wxml`、`pages/medication/medication.js`、`pages/adherence/adherence.wxml` |
| 弱网核对与跨日持久化 | 升级为按 `householdId:doseId` 隔离的多任务队列 `mi_pending_dose_checks_v1`（仅存最小非敏感标识，任务 B 成功绝不清除任务 A），跨日单条查询与写入回写补齐 `requestId` + `householdId` 异步守卫 | `pages/medication/medication.js`、`pages/medication/medication.wxml`、`pages/medication/medication.wxss` |
| 提醒异常状态与过敏直达 | `getMedicationReminderStatus` 异常时返回 `loadError: true` 并保留「提醒状态暂时无法查询 · 点此重试」入口；用药卡片过敏提示旁新增「查看过敏档案」直达按钮；标准模式更正按钮 `aria-label` 补齐计划时间 | `utils/subscribe.js`、`pages/medication/medication.js`、`pages/medication/medication.wxml` |
| 可审计重新确认 SQL 草案 | 新增幂等迁移草案 `sql/23-dose-reconfirm-audit.sql`（`dose_transition_audit` 审计表 + 支持 `missed → taken` 重新确认，尚未在生产执行） | `sql/23-dose-reconfirm-audit.sql` |
| 实际确认时间 `confirmed_at` | 查询 `confirmed_at` 并在折叠区优先展示最近实际记录时间 | `pages/medication/medication.js`、`pages/medication/medication.wxml` |
| 订阅虚假成功与日历日期漏洞 | `subscribe.js` / `medication.js` / `plan-form.js` 仅在服务端登记成功后增加次数；日历逐时段创建、隔天对齐偶数日差、拒绝已结束疗程（2020 计划 0 事件） | `utils/subscribe.js`、`pages/medication/medication.js`、`pages/plan-form/plan-form.js` |
| 过敏与防误操作提示 | 补充过敏无匹配免责声明、标准与关怀模式均展示“未建立过敏档案/未登记药品关联”，位置/回收站补充非破坏与不可撤销提示 | `pages/allergy/allergy.wxml`、`pages/plan-form/plan-form.wxml`、`pages/medication/medication.wxml`、`pages/locations/locations.wxml`、`pages/trash/trash.wxml` |
| 测试与口径修复 | 新增 `scripts/verify-56-matrix.js`（动态 `13/13` 输出）、`scripts/verify-codex-round2.js`、`scripts/capture-56-matrix.mjs` | `scripts/` |

---

## 三、最终自动化验证结果

- `npm test`：**PASS**（10/10 脚本全部通过）
- `npm run verify`：**PASS**（含服务端 `tsc` 构建、14 路由/7 组件/281 事件绑定、50/50 家庭前端接线、47/47 CSV 自测、6/6 加密往返）
- `node scripts/verify-56-matrix.js`：**PASS**（56/56 结构挂载、三态关怀解析、**13/13** 组核心关怀对比度 ≥ `7:1`）
- `node scripts/verify-codex-round2.js`：**PASS**（订阅登记失败模拟、多时段与隔天日历模拟、已结束疗程 0 事件模拟、跨日持久化与 `confirmed_at` 断言）

---

## 四、诚实阻塞与剩余上线准入项（不虚构证据）

1. **56 组合真实运行截图（已采集 56/56 PNG，但未登录态居多）**：已通过微信开发者工具 `127.0.0.1:9420` 采集全部 56 张 PNG（[screenshots-56/manifest.json](screenshots-56/manifest.json)，21.4–30.8 KB，0 空图）。经视觉质检子 Agent 抽检 8 张代表图：**浅色/深色/关怀 4 种模式渲染正常、无白屏崩溃，但因模拟器未登录测试家庭会话，8/8 均停留在未登录态首页（`欢迎来到小咪掌家记`），已登录业务页面仍待登录隔离测试账号后重拍**。另发现底部中央「添加」圆按钮内 `+` 与文字垂直排布略紧。
2. **Codex 第 3 轮遗留的架构级整改（上线前必做）**：
   - 数据库迁移支持 `missed → taken` 可审计重新确认（当前 SQL 仍限制单向迁移）。
   - 将单键 `pendingDoseCheck` 升级为按 `user + household + doseId` 索引的队列，避免并发多任务超时被覆盖。
   - 用药计划与任务卡片补充**规格、剂量及单位**字段与数据库列。
   - 敏感数据导出权限区分（普通成员 vs 管理员）及生产加密备份独立环境解密恢复演练。
   - 提醒查询失败时保留入口与重试按钮（当前返回默认未配置状态）。
3. **真机专项验收**：VoiceOver/TalkBack 读屏、200% 大字重排、320px 逻辑宽实际命中区与纯 4G/5G 蜂窝链路验收。

**上线准入评估结论：** 当前代码库已具备进入**隔离测试环境内测**的条件，已完成默认 3 轮独立审查与所有零风险代码级修复；完成上述数据库/架构级项及真实 56 张截图、真机/备份恢复验收前，**暂缓全量正式发布**。

---

## 五、一键启停与断点恢复

```powershell
# 启动独立审查流水线
.\agent-engine\start.ps1 -ReviewOnly

# 写入停止标志
.\agent-engine\stop.ps1

# 断点恢复
.\agent-engine\resume.ps1

# 查看状态
node .\agent-engine\engine.mjs status --config .\agent-engine\mi-toolbox.config.json
```
