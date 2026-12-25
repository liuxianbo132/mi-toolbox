# 小咪工具箱（小咪掌家记）

家庭物品**保质期 + 用药管理**微信小程序，支持家庭成员共享库存、极简多批次录入、AI 拍照识图、药品过敏冲突预警、用药计划打卡及微信用药提醒。

**当前版本：`v1.0.1`（包版本 `3.0.0`）**（独立后端 Fastify + PostgREST + PostgreSQL 17，SQL 迁移至 24）。
[更新日志](CHANGELOG.md) · [项目综合报告](docs/PROJECT-STATUS.md) · [架构说明](docs/ARCHITECTURE.md) · [部署手册](docs/DEPLOYMENT.md)

---

## 核心功能

| 模块 | 内容 |
|---|---|
| **库存与保质期** | 极简多批次录入（支持无到期日、到期日直填或生产日期 + 保质期换算）、临期三色分级（过期 / 危险 / 警告）、品类与存放位置筛选、批次开封 / 用完 / 报废、回收站软删除与恢复 |
| **快捷录入与 AI 识图** *(v1.0.1 新增)* | 猫耳底部弹层快捷入口、扫码录入、服务端代理 AI 拍照识图（`pages/photo-recognize` + `/vision/recognize`）与双协议降级回填 |
| **家庭协作与安全** | 微信登录会话隔离、邀请码加入与移除成员自动轮换邀请码、成员离队历史保留、一人一家庭门禁、PostgreSQL 行级权限（RLS）隔离 |
| **用药管理与过敏** | 成员过敏档案（三分类）、药品×过敏原关联、冲突标红（禁用拦截 / 慎用提示）、用药计划（每日 / 隔日，疗程 ≤180 天）、整疗程 doses 原子生成、打卡与自动漏服判定 |
| **微信用药提醒** *(v1.0.1 新增)* | 对接微信一次性订阅消息（模板 `4471`，推给绑定计划的本人 + 同家庭在册管理员并自动去重）；计划页显式同步授权、用药页三态状态展示与续订、AES-256-GCM 加密 `openid` 通道与幂等防重；长期规律服药支持一键写入手机系统日历（`wx.addPhoneRepeatCalendar` / `wx.addPhoneCalendar`） |
| **体验与报告** | 跟随系统 / 浅色 / 深色三态主题、大字模式、用药依从性周/月报告、操作流水按月统计、JSON / CSV 数据导出 |

---

## 界面预览

以下均为脱敏合成数据渲染（浅色标准 + 深色大字双态实测通过）：

| 今日看板（浅色） | 家庭库存（浅色） | 今日用药（浅色） | 物品详情（浅色） |
|---|---|---|---|
| ![](docs/evidence/2026-12-13/rc6d-390-light/home.png) | ![](docs/evidence/2026-12-13/rc6d-390-light/inventory.png) | ![](docs/evidence/2026-12-13/rc6d-390-light/medication.png) | ![](docs/evidence/2026-12-13/rc6d-390-light/item.png) |

| 用药依从性（浅色） | 过敏档案（浅色） | 今日看板（深色大字） | 今日用药（深色大字） |
|---|---|---|---|
| ![](docs/evidence/2026-12-13/rc6d-390-light/adherence.png) | ![](docs/evidence/2026-12-13/rc6d-390-light/allergy.png) | ![](docs/evidence/2026-12-13/rc6d-390-dark-large/home.png) | ![](docs/evidence/2026-12-13/rc6d-390-dark-large/medication.png) |

---

## 版本更新日志

完整记录见 [`CHANGELOG.md`](CHANGELOG.md)。

### `v1.0.1`（2026-12-16）— AI 识图、极简多批次录入与微信用药提醒
- **AI 拍照识图与极简录入（SQL 20）**：新增猫耳底部弹层 `components/add-item-sheet/`、拍照识图页 `pages/photo-recognize/` 与服务端 `server/src/vision.ts`；支持多批次原子入库与无到期日物品（`sql/20-multi-batch-and-nullable-expiry.sql`）。
- **微信用药提醒推送（SQL 21）**：新增 `sql/21-medication-reminders.sql` 与 `server/src/medication-reminder.ts`（AES-256-GCM 加密 `openid` 通道、微信 `stable_token` 缓存、每分钟到点不早发幂等调度、本人 + 管理员双推去重、单次 `+1` 配额校验及 `43101`/`45009` 错误处理），对齐模板 `4471`（`thing2`/`time3`/`thing5`/`thing6`）；小程序新增计划页显式授权按钮、用药页三态状态展示与「加入手机日历」长期提醒补充。

### `v1.0.0`（2026-12-14）— 独立部署完整版（RC6 基线）
- **独立自管后端与数据安全（SQL 1–19）**：完成 Fastify + PostgREST v16.6 + PostgreSQL 17 独立 Docker Compose 架构，支持微信身份 HMAC 绑定、JWT 会话撤销、移除成员原子轮换邀请码、照片私有存取、定时加密备份与异卷恢复证明（`recover-new --resume` 13/13 通过）。
- **全功能小程序 V3.1**：覆盖家庭协作、库存/批次/临期三色看板、存放位置、扫码录入、操作流水、回收站、过敏三分类档案、用药计划与漏服判定、周/月依从性报告、三态主题与大字模式，通过 390×844 与 375×812 双尺寸浅色/深色大字 UI 复审及局域网双手机真机预演。

---

## 技术栈与架构

- **前端**：微信小程序原生（WXML / WXSS / JS），无第三方 UI 框架
- **后端**：Node 24 + Fastify（`server/`）+ PostgREST v16.6 + PostgreSQL 17（Docker Compose 独立部署）
- **定时任务**：服务端内置每 5 分钟漏服翻转（`mi_local.mark_missed()`）与每 1 分钟微信用药提醒幂等调度（默认到点触发、不早发）
- **数据隔离与备份**：业务表受 RLS 保护；微信身份哈希、加密 `openid`、会话撤销与提醒日志隔离在 `mi_stage` / `mi_local` schema（`anon`/`authenticated` 零权限）；支持定时加密备份与异卷恢复校验

## 目录结构

```text
pages/         home 看板 · inventory 库存 · item 详情 · item-form 多批次录入
               photo-recognize 拍照识图 · scan 扫码 · profile 我的 · locations 位置
               records 流水 · medication 用药 · plan-form 计划 · allergy 过敏档案
               adherence 依从性 · trash 回收站
components/    add-item-sheet 猫耳录入弹层 · batch-form 批次表单 · entry-field 输入控件
               state-view 页面状态 · wechat-login-panel 微信登录面板
server/        Fastify API（微信认证、PostgREST 代理、图片处理、AI 识图、微信用药提醒）
utils/         API 客户端、微信会话与续期、订阅授权与手机日历、日期/过敏/疗程/主题工具
sql/           01–12 业务基线与事务 · 14–19 独立部署安全加固 · 20 多批次与无到期日 · 21 微信用药提醒
               22 公开微信自动注册与识图配额 · 23 漏服补记审计 · 24 用药计划剂量字段
scripts/       全量静态/业务/前端/迁移/加密/用药提醒自动化验证与运维脚本
docs/          架构、部署、备份恢复、数据契约、UI 复审与验收证据
```

## 验证命令

```bash
# 全量回归（静态、业务、服务端 tsc 编译、路由矩阵、前端链路、CSV 迁移、加密往返）
npm run verify

# 录入 UI 与 AI 识图专项回归
node scripts/verify-v31-intake.js

# 微信用药提醒专项验证（SQL 21、AES-GCM、模板 4471、跨日时区、并发幂等、HTTP +1 校验与日历降级）
node scripts/verify-medication-reminder.mjs
```

## 微信用药提醒环境变量（可选，默认关闭）

在服务端运行时 `.env` 配置以下项即可启用微信一次性用药提醒（不入库、默认 `0` 关闭）：

```env
MI_MED_REMINDER_ENABLED=1
MI_MED_REMINDER_TEMPLATE_ID=<微信一次性订阅模板ID>
MI_MED_REMINDER_OPENID_KEY=<64位随机hex>
MI_MED_REMINDER_MINIPROGRAM_STATE=formal
```

> 个人主体 / 备忘录类目小程序仅支持微信一次性订阅消息（每次授权可发送 1 条，无法申请微信长期订阅）；长期规律服药建议同时使用用药页「计划管理 → 加入手机日历」或系统闹钟。

## 核心文档

| 文档 | 说明 |
|---|---|
| [`CHANGELOG.md`](CHANGELOG.md) | 版本更新日志（`v1.0.0` / `v1.0.1`） |
| [`docs/PROJECT-STATUS.md`](docs/PROJECT-STATUS.md) | 项目综合报告与当前验收状态 |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 独立部署系统架构与安全边界 |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | 服务端构建、部署与运维手册 |
| [`docs/BACKUP-RECOVERY.md`](docs/BACKUP-RECOVERY.md) | 加密备份、异卷恢复与续验加固指南 |
| [`docs/data-contract.md`](docs/data-contract.md) | 数据模型、字段、RPC 与 RLS 契约 |
