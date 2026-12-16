# 小咪工具箱（小咪掌家记）

家庭物品**保质期 + 用药管理**微信小程序，支持家庭成员共享库存、极简多批次录入、AI 拍照识图、药品过敏冲突预警、用药计划打卡及微信用药提醒。

**当前版本：`v1.0.1`**（独立后端 Fastify + PostgREST + PostgreSQL 17，SQL 迁移至 21）。[更新日志](CHANGELOG.md) · [项目综合报告](docs/PROJECT-STATUS.md) · [架构说明](docs/ARCHITECTURE.md) · [部署手册](docs/DEPLOYMENT.md)

## 核心功能

| 模块 | 内容 |
|---|---|
| 库存与保质期 | 极简多批次录入（支持无到期日、到期日直填或生产日期 + 保质期换算）、临期三色分级（过期 / 危险 / 警告）、品类与存放位置筛选、批次开封 / 用完 / 报废、回收站软删除与恢复 |
| 快捷录入与 AI 识图 | 猫耳底部弹层快捷入口、扫码录入、服务端代理 AI 拍照识图（`pages/photo-recognize` + `/vision/recognize`）与双协议降级回填 |
| 家庭协作与安全 | 微信登录会话隔离、邀请码加入与移除成员自动轮换邀请码、成员离队历史保留、一人一家庭门禁、PostgreSQL 行级权限（RLS）隔离 |
| 用药管理与过敏 | 成员过敏档案（三分类）、药品×过敏原关联、冲突标红（禁用拦截 / 慎用提示）、用药计划（每日 / 隔日，疗程 ≤180 天）、整疗程 doses 原子生成、打卡与自动漏服判定 |
| 微信用药提醒 | 对接微信一次性订阅消息（模板 `4471`，推给绑定计划的本人 + 同家庭在册管理员并自动去重）；计划页显式同步授权、用药页三态状态展示与续订、AES-256-GCM 加密 `openid` 通道与幂等防重；长期规律服药支持一键写入手机系统日历（`wx.addPhoneRepeatCalendar` / `wx.addPhoneCalendar`） |
| 体验与报告 | 跟随系统 / 浅色 / 深色三态主题、大字模式、用药依从性周/月报告、操作流水按月统计、JSON / CSV 数据导出 |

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
| [`CHANGELOG.md`](CHANGELOG.md) | 版本更新日志（当前 `v1.0.1`） |
| [`docs/PROJECT-STATUS.md`](docs/PROJECT-STATUS.md) | 项目综合报告与当前验收状态 |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 独立部署系统架构与安全边界 |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | 服务端构建、部署与运维手册 |
| [`docs/BACKUP-RECOVERY.md`](docs/BACKUP-RECOVERY.md) | 加密备份、异卷恢复与续验加固指南 |
| [`docs/data-contract.md`](docs/data-contract.md) | 数据模型、字段、RPC 与 RLS 契约 |

## 界面预览

微信开发者工具渲染，使用合成数据。[全部 V3 截图](docs/screenshots/v3-runtime/README.md)

| 临期看板 | 库存 | 用药 | 我的 |
|---|---|---|---|
| ![](docs/screenshots/v3-runtime/01-home-products.jpg) | ![](docs/screenshots/v3-runtime/02-inventory-products.jpg) | ![](docs/screenshots/v3-runtime/03-medication.jpg) | ![](docs/screenshots/v3-runtime/04-profile.jpg) |

| 用药依从性报告 | 回收站 | 物品详情 |
|---|---|---|
| ![](docs/screenshots/v3-runtime/05-adherence.jpg) | ![](docs/screenshots/v3-runtime/13-trash.jpg) | ![](docs/screenshots/v3-runtime/07-item.jpg) |
