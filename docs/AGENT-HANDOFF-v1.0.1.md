# 小咪工具箱（小咪掌家记）· Agent 完整交接报告（v1.0.1）

**更新时间**：2026-12-17 00:10 (+08:00)  
**仓库**：`liuxianbo132/mi-toolbox`（主工作区 `d:\Code\Project\mi-toolbox`）  
**当前分支与标签**：`feat/backend-migration` / `main` 已对齐；GitHub Releases 已发布 `v1.0.0`（RC6 基线 `7b5377d`）与 `v1.0.1`（AI 识图 + 多批次录入 + 微信用药提醒）。

---

## 1. 一句话现状与验收分级

| 维度 | 状态 | 说明 |
| :--- | :--- | :--- |
| **本地全量回归** | **PASS** | `npm run verify`（165 静态、14 路由 7 组件 259 事件绑定、48 前端、47 CSV、6 加密、`tsc` 编译）、`verify-v31-intake.js`、`verify-medication-reminder.mjs` 全绿 |
| **SQL 迁移链（1–21）** | **PASS** | 隔离 `postgres:17` 容器实测 `19 → 20 → 21` 升级、幂等重跑及 `anon`/`authenticated` `42501` 最小权限拒绝 |
| **微信用药提醒真机实发** | **PASS（局域网开发版）** | `mi-home-server` 独立测试栈 `:8089` 真机实发模板 `4471` 成功送达微信「服务通知」 |
| **录入 UI + AI 识图** | **PASS（已验收）** | 猫耳弹层、极简多批次录入、无到期日支持、`pages/photo-recognize` 与 `/vision/recognize` 已合并入主线 |
| **72 小时稳定性观测** | **进行中（独立栈保护）** | `mi-rc6-trial`（`192.168.5.48:8088`）保持原样未被打断，每日 02:15 加密备份正常运行 |
| **正式对外生产放行** | **外部阻塞** | 待：ICP 备案 HTTPS 域名（关闭调试终验）、WorkBuddy 旧云数据出口（如仍需历史迁移）、72h 观测收口 |

---

## 2. 系统架构与核心文件索引

### 2.1 技术栈
- **小程序端**：原生微信小程序（WXML / WXSS / JS，无第三方 UI 框架），14 个页面 + 7 个组件（含 `custom-tab-bar`），支持浅色 / 深色 / 跟随系统三态主题与大字模式。
- **服务端**：Node 24 + Fastify（`server/src/`）+ PostgREST v16.6 + PostgreSQL 17（Docker Compose 独立部署，见 `compose.family-test.yaml`）。
- **数据隔离**：
  - `public.*` 业务表受 PostgreSQL RLS 保护；
  - `mi_stage.wechat_identity` 存微信 `openid` 不可逆 HMAC 哈希；
  - `mi_local.*` 存私有照片、会话撤销黑名单、恢复证明、AES-256-GCM 加密 `openid` 通道、订阅配额与提醒发送日志，对 `anon`/`authenticated` 零权限，仅授权 `mi_local_job`。

### 2.2 关键代码位置
| 模块 | 核心文件 |
| :--- | :--- |
| **服务端入口与调度** | `server/src/index.ts`（每 5 分钟 `mi_local.mark_missed()`，每 1 分钟 `dispatchDueReminders()`）、`server/src/init.ts` |
| **微信认证与照片** | `server/src/wechat-auth.mjs`、`server/src/wechat-identity.mjs`、`server/src/photos.ts` |
| **AI 拍照识图** | `server/src/vision.ts`、`pages/photo-recognize/*`、`utils/vision.js`、`tools/ai-recognition-poc/*` |
| **微信用药提醒** | `server/src/medication-reminder.ts`、`sql/21-medication-reminders.sql`、`utils/subscribe.js`、`pages/medication/*`、`pages/plan-form/*` |
| **快捷录入与库存** | `components/add-item-sheet/*`、`pages/item-form/*`、`pages/scan/*`、`pages/inventory/*`、`pages/item/*`、`sql/20-multi-batch-and-nullable-expiry.sql` |
| **API 客户端与会话** | `utils/cloud.js`、`utils/local-api-client.js`、`utils/family-api-client.js`、`utils/family-auth.js`、`utils/backend-environment.js` |
| **迁移总登记表** | `sql/migrations.json`（唯一来源，新增任何 `sql/NN-*.sql` 必须同时登记 `late` 和 `drift` 探针，否则 `init.ts` 拒绝启动） |

---

## 3. 数据库迁移现状（SQL 1–21）

`mi_local.initialized` 预期版本集合：`1,14,15,16,17,18,19,20,21`。
- `1`：合并基础业务表（`households`, `members`, `locations`, `items`, `batches`, `records`, `allergies`, `drug_allergy_links`, `medication_plans`, `medication_doses`, 幂等请求表、事务 RPC 与 RLS）。
- `14`：`mi_stage.wechat_identity` 微信身份绑定。
- `15`：`mi_local.item_photos` 私有物品照片。
- `16`：写权限边界加固。
- `17`：`mi_local.revoked_sessions` JWT 登出撤销。
- `18`：移除成员原子轮换邀请码。
- `19`：`mi_local.restore_attestation` 异卷恢复证明加固。
- `20`：`sql/20-multi-batch-and-nullable-expiry.sql`（多批次原子入库 `create_stock_batches_atomic` + 允许无到期日）。
- `21`：`sql/21-medication-reminders.sql`（`wechat_push_channels`、`medication_reminder_subscriptions`、`medication_reminder_deliveries`、`find_due_medication_reminders`）。

---

## 4. 微信用药提醒完整设计说明（供接手维护）

1. **微信平台资格边界**：当前账号为**个人主体 + 工具→备忘录类目**，不具备微信长期订阅资格，严禁冒用医疗/政务资质。当前选用一次性订阅模板 **编号 `4471`**（模板 ID 配置在服务端环境变量，不硬编码）。
2. **模板 `4471` 真实字段映射**（已内置为 `DEFAULT_FIELD_MAP`）：
   - `itemName`（药品名）→ `thing2`（≤20 字，剔除控制字符）
   - `scheduledTime`（时间）→ `time3`（`YYYY年MM月DD日 HH:mm`，默认 `Asia/Shanghai`）
   - `tips`（备注）→ `thing5`（本人：`请按时服药并在小程序打卡`；管理员：`请提醒{姓名}按时服药`）
   - `memberName`（姓名）→ `thing6`（≤20 字，`thing` 类型兼容数字/中英混排）
3. **提醒对象规则**：推给 **绑定计划的本人 + 同家庭在册管理员**（本人即管理员自动去重为 `patient_admin`；已离队成员、已取消计划、软删除药品自动排除）。
4. **防重、配额与容错**：
   - 默认 `MI_MED_REMINDER_LEAD_MINUTES=0`（到点触发，不早发），`GRACE_MINUTES=10` 容忍重启抖动；
   - `POST /reminders/medication/subscribe` 严格限制单次有效授权只 `+1`（上限 50），拒绝客户端放大 `count`；
   - `(dose_id, recipient_user_id)` 唯一约束防并发/重启重发；
   - `40001`/`42001` 自动刷新 `stable_token` 重试；`43101`（拒收）直接清零配额；`45009`（限流）或网络异常退还 `1` 次配额；
   - 脱敏日志仅输出 `dose/role/errcode`，零明文 `openid`/`appSecret`/病历信息。
5. **长期用药提醒组合拳**：
   - **打卡无感续订**：若用户在微信授权弹窗勾选「总是保持以上选择」，`medication.js` 通过 `wx.getSetting({ withSubscriptions: true })` 识别后，在点「确认已服」打卡时静默 `+1` 额度（零弹窗打扰）；未勾选者绝不弹窗打扰。
   - **手机系统日历**：用药页「管理 → 加入手机日历」调用原生 `wx.addPhoneRepeatCalendar` / `wx.addPhoneCalendar` 写入系统重复日程，作为每日规律服药的强提醒补充。
   - **可选私有 Webhook 通道（默认关闭）**：服务端配置 `MI_MED_REMINDER_WEBHOOK_URL`（支持自动识别企业微信 `qyapi.weixin.qq.com`、PushPlus `pushplus.plus` 或通用 JSON），复用 SQL 21 幂等表（`recipient_user_id='__webhook__'`），零微信配额也能送达；对外部署不配即完全静默。

---

## 5. `mi-home-server`（`192.168.5.48`）当前运行环境盘点

> **重要纪律**：严禁随意覆盖或清理正在跑 72 小时观测的 `mi-rc6-trial`（`:8088`）和历史只读审计卷 `mi-family-trial`！

| 栈名 | 端口（环回 / 局域网） | 镜像与 SQL | 状态与用途 |
| :--- | :--- | :--- | :--- |
| `mi-home-trial` | `127.0.0.1:45580` | 历史保留栈 | 长期运行，勿动 |
| `mi-rc6-trial` + `mi-rc6-lan-gateway` | `45590` / `192.168.5.48:8088` | `mi-codex:rc6-20261214` (SQL 19) | **72 小时稳定性观测 + 每日 02:15 加密备份运行中，勿动** |
| `mi-v101-test` + `mi-v101-lan-gateway` | `45595` / `192.168.5.48:8089` | `mi-codex:v1.0.1-20261216` (SQL 21) | **v1.0.1 独立真机测试栈**（已克隆 `:8088` 数据快照、已放行 `/reminders/` 与 `/vision/` 网关路由、已开启微信用药提醒测试开关） |

- **本机独立局域网真机预览目录**：`D:\Code\mi-lan-preview-v101`（仓库外，AppID 已对齐 `wxe283d0c4444ada92`，直连 `http://192.168.5.48:8089`，已带 `packOptions.ignore` 保证主包 < 2MB）。
- **独立历史开发工作树**：`D:\Code\Orca\workplaces\mi-toolbox\wechat-medication-reminder`（分支 `feat/wechat-medication-reminder` 已合入主分支，可保留或经用户批准后清理）。

---

## 6. 接手 Agent 必跑验证与红线清单

### 必跑验证命令
```bash
npm run verify
node scripts/verify-v31-intake.js
node scripts/verify-medication-reminder.mjs
```

### 操作红线（必须先请示项目所有者）
1. 不得未经批准删除文件、目录、Docker 数据卷或修改 Git 历史；
2. 不得自动 `git commit`、`git push`、`git reset --hard` 或修改生产/运行中的 `.env`、密钥、证书；
3. 不得在日志、文档或提交中暴露真实 `AppSecret`、`OPENID_KEY`、数据库密码、明文 `openid` 或真实家庭成员病历；
4. 若升级 nginx 正式网关模板，注意在 `ops/nginx.conf.example` 同步放行 `reminders/medication/(status|subscribe)$` 与 `vision/(status|recognize)$`。

---

## 7. 待闭环外部事项（下一步路线）

1. **生产网关配置同步**：将测试栈验证通过的 `/reminders/` 与 `/vision/` 白名单规则同步至正式 `ops/nginx.conf.example`；
2. **v1.0.1 镜像升级正式试用栈**：待 `mi-rc6-trial` 72 小时稳定性观测收口后，按标准更新流程将 `mi-rc6-trial` 备份并升级至 `v1.0.1`（或迁移至备案域名国内 2C4G 轻量云）；
3. **对外域名与正式版提审**：完成域名 ICP 备案与 HTTPS 接入，关闭调试做正式体验版双机终验；若未来商业化需要微信内无限次推送，按「企业主体 + 认证服务号模板消息（UnionID）」扩展通知通道。
