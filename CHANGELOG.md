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
  - 归档 RC6 统一 SQL 19 演练、375×812 双尺寸 UI 复审、服务器评估与 2026-12-16 局域网双手机预演证据。

### Verification
- `npm run verify`：PASS（165 项静态、14 路由 7 组件 259 处事件绑定、48 项前端链路、47 项 CSV、6 项加密、`tsc` 编译）。
- `node scripts/verify-v31-intake.js`：PASS。
- `node scripts/verify-medication-reminder.mjs`：PASS。
- 隔离 `postgres:17` 容器演练：`SQL 19 → 20 → 21` 升级、幂等重跑、权限边界、跨家庭隔离与并发幂等全部 PASS。
- 真机微信服务通知实发验证：待局域网独立测试栈 `:8089` 真机闭环。
