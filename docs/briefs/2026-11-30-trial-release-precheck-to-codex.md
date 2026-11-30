# 给 Codex：测试库试用版发布前预检结论（2026-11-30）

## 结论

**客户端侧预检全部通过，线上试用包已由用户通过预览面板「分享 → 更新」发布（2026-11-30 00:30 确认）。** 该步骤为手动发布动作，无工具可替代，Codex 可直接进入手机端验收。

## 当前状态（三句话）

| 层 | 状态 |
| --- | --- |
| 数据库（测试库） | ✅ SQL 12 已执行，`category` 可空 text + `allergies_category_check` 已验证；详见 [迁移回执](2026-11-29-sql12-test-db-migration-result.md) |
| 代码（测试工程） | ✅ 与最新构建产物一致，构建守卫 PASS，HEAD `9ef8b02` |
| 线上试用包 | ✅ **已发布**（用户 2026-11-30 00:30 确认，经预览面板「分享 → 更新」） |

## 预检明细（6 项全绿）

| 检查项 | 实测 | 结论 |
| --- | --- | --- |
| 应用卡绑定目录 | `.wbapp_aISKVHWdNbJs6OUmKDenQv.genie` → `localDir: D:\Code\Project\mi-toolbox-test-env` | ✅ 无错发主工作区风险 |
| 生产卡对照 | `.wbapp_r53cbHLLmYxU6r3LT4wbA6.genie` → `localDir: D:\Code\Project\mi-toolbox` | ✅ 两卡互不串 |
| 工程 AppID | `project.config.json` → `wx4703afcc8d89627f` | ✅ 独立试用 AppID |
| 云配置绑定 | `workBuddyOAuthClientId` 后缀 `_wbapp_aISKVHWdNbJs6OUmKDenQv`，endpoint `https://mp-api.app.workbuddy.host` | ✅ 指向测试库 |
| 代码新鲜度 | `prepare-v3-test-build.mjs` 产物 vs `test-env`：差异仅 `assets/illustrations/raw`、`package-lock.json`、`project.private.config.json` | ✅ 核心代码完全一致，无需重建 |
| 资源完整性 | `git ls-files` 覆盖 `assets/illustrations/v3` 53/53，未跟踪 0；test-env 同为 53 | ✅ 无破图风险 |

构建守卫输出原文：`PASS: test-only config and AppID guard, source workspace HEAD 9ef8b02`

## 发布动作（已完成，用户手动执行）

1. 打开「小咪测试库」应用卡预览面板
2. 右上角「分享 / Share」图标（位于刷新与「…」之间）
3. 在**试用版**那一行点「**更新**」
4. 状态变「已发布」后，悬停二维码图标取码

> 注意：改代码不会自动同步线上；不点「更新」，线上包保持旧版本。这也是此前「线上试用包本轮尚未更新」的原因。

## 更新后建议复验（4 项）

| 验证项 | 预期 |
| --- | --- |
| 分类写入 | 过敏档案新增可选「药物 / 食物 / 其他」 |
| 历史待分类显示 | 旧 3 条仍显示未分类，不报错 |
| 非法值拦截 | 非三值写入被 CHECK 拒绝 |
| 归因正确 | 包内云配置仍指向 `wbapp_aISKVHWdNbJs6OUmKDenQv`，非生产 |

## 真机验收加成员路径（供第二账号使用）

产品内加家庭成员不靠后台，靠邀请码，两步：

1. **邀请方**（已在家庭）：「我的」→ 家庭管理 → 「复制邀请码」（`household.invite_code`，8 位）。
2. **被邀请方**（新账号）：用微信打开同一试用版 → 首页「设置家庭空间」→「加入已有家庭」→ 输入邀请码 → 「加入家庭」（`join_household(p_code)`）。

约束与注意：

- **一人一家庭门禁**：被邀请方若已在其他家庭，须先退出；`owner` 不能直接退出（返回 `owner_cannot_leave`），需转让或解散。
- 加入成功后，邀请方「我的」→ 家庭成员列表出现新成员，可设置昵称；成员可被移除（`remove_member`），移除后历史记录保留（`left_at` 软删除）。
- 试用版首次打开若提示无权限，属体验权限未批准，需创建者/管理员批准后重试。

## 生产侧

生产 `wbapp_r53cbHLLmYxU6r3LT4wbA6` 本轮**零操作**：SQL 12 未执行，`allergies.category` 仍为 `null`。正式版继续暂缓。

## 未做的事

- 未代替用户执行试用版上传/发布（该步骤在预览面板手动完成，已于 2026-11-30 00:30 由用户执行）
- 未对生产库执行任何 DDL/DML
- 未修改代码、云配置、RLS 或 cron

## 一并回写验收报告

已在 `docs/briefs/v3-rc-acceptance-2026-11-28.md` 第 6 条后追加「实测记录：RLS 下的聚合口径」：测试库复验的 `total_rows=3` 是 `mode=read` 角色在 RLS 下的**可见行数**，不能当作真实总数；后续以「行数不变」为口径的复验须先确认角色能绕过 RLS 或改用 `mode=migrate` 只读聚合，否则会把「不可见」误判为「行数变少」。
