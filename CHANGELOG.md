# Changelog

All notable changes to **小咪工具箱 / 小咪掌家记 (`mi-toolbox`)** are documented in this file.

## [v1.0.1] - 2026-12-16

### Added
- **微信用药提醒通道（SQL 21）**
  - 新增 `sql/21-medication-reminders.sql`（独立隔离在 `mi_local` schema，对 `anon`/`authenticated` 零权限）：加密 `openid` 投递通道、一次性订阅配额表、幂等发送日志表及 `find_due_medication_reminders` 目标查询函数。
  - 提醒对象覆盖**绑定计划的本人 + 同家庭在册管理员**（本人即管理员自动去重，离队成员自动排除）。
  - 服务端新增 `server/src/medication-reminder.ts`：`/auth/wechat` 登录时以独立密钥 AES-256-GCM（AAD 绑定 `user_id`）加密落库 `openid`；实现微信 `stable_token` 内存缓存与 `40001` 自动刷新、每分钟幂等调度（默认 `leadMinutes=0` 到点不早发）、一次性配额单次 `+1` 校验、`43101` 拒收清零、`45009`/超时退还配额及脱敏日志。
  - 默认字段映射对齐微信一次性订阅模板 `4471`（`thing2` 药品名、`time3` `YYYY年MM月DD日 HH:mm`、`thing5` 备注、`thing6` 姓名）。
  - 小程序计划页新增显式同步手势「开启微信提醒（+1 次）」按钮与一次性规则说明；用药页展示三态授权状态（「已获授权 / 需要再次订阅 / 不可用」及无额度跳过提示），并在计划管理菜单提供「加入手机日历」（原生 `wx.addPhoneRepeatCalendar` / `wx.addPhoneCalendar`）作为长期规律服药补充。
  - 新增全链路验证脚本 `scripts/verify-medication-reminder.mjs` 并补齐 `server/src/mock-wechat.ts` 模拟接口；在 `compose.family-test.yaml` 中透传可选 `MI_MED_REMINDER_*` 环境变量（默认关闭）。
- **极简多批次录入与 AI 拍照识图（SQL 20）**
  - 新增 `sql/20-multi-batch-and-nullable-expiry.sql` 支持多批次原子入库与无到期日物品。
  - 新增猫耳底部弹层 `components/add-item-sheet/`、拍照识图页 `pages/photo-recognize/` 与服务端 `server/src/vision.ts` 识图通道及双协议降级。

### Verification
- `npm run verify`：PASS（165 项静态、14 路由 7 组件 259 处事件绑定、48 项前端链路、47 项 CSV、6 项加密、`tsc` 编译）。
- `node scripts/verify-v31-intake.js`：PASS。
- `node scripts/verify-medication-reminder.mjs`：PASS。
- 隔离 `postgres:17` 容器演练：`SQL 19 → 20 → 21` 升级、幂等重跑、权限边界、跨家庭隔离与并发幂等全部 PASS。

---

## [v1.0.0] - 2026-12-14

### Added
- **独立自管后端架构（SQL 1–19）**
  - 完成 Node 24 + Fastify + PostgREST v16.6 + PostgreSQL 17 独立 Docker Compose 部署，彻底脱离第三方云依赖。
  - 实现微信登录 HMAC 身份映射、JWT 12 小时会话与单设备注销撤销、成员移除原子轮换邀请码、物品照片私有存取（去 EXIF 重编码）、每日加密备份与异卷恢复证明（`recover-new --resume` 13/13 通过）。
- **家庭库存与保质期管理**
  - 支持物品与批次录入、临期三色分级（过期/危险/警告）、存放位置管理、扫码录入、开封/用完/报废状态流转、操作流水按月汇总、回收站恢复与二次确认彻底删除、JSON/CSV 数据导出。
- **家庭用药与过敏安全**
  - 支持三分类过敏档案、药品×过敏原禁用/慎用关联预警、每日/隔日用药计划（≤180 天）原子生成、服药打卡、每 5 分钟自动漏服翻转与周/月依从性报告。
- **体验与视觉（V3.1）**
  - 支持浅色 / 深色 / 跟随系统三态主题、大字模式与底部毛玻璃导航；通过 `390×844` 与 `375×812` 双尺寸浅色/深色大字 UI 复审及 `mi-home-server` 局域网双手机真机预演。
