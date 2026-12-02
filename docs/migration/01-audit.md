# 后端依赖审计

基线为 main 的 399a8c3。创建 feat/backend-migration 前发现四份未跟踪的 docs/briefs 文档，已保留。以下范围来自仓库源码扫描。

| 能力 | 原有调用位置 | 本地迁移方式 |
| --- | --- | --- |
| 登录、会话 | app.js、utils/data-access.js、pages/profile/profile.js、components/login-panel/login-panel.js | app.js 保持会话入口，本地测试身份由 API 签发，微信和可选邮件登录仍由 WorkBuddy 适配 |
| 查询、关联及分页 | pages/ 下 home、inventory、item、item-form、profile、plan-form、medication、adherence、allergy、locations、records、scan、trash；utils/export.js | 兼容现有 select、eq、is、in、gte、lt、order、limit、range 调用，交给 PostgREST 原生查询与关联 |
| 新增、修改、删除 | utils/data-access.js、utils/workbuddy-data-access.js，及 item、profile、allergy、locations 等页面 | 共用原有字段白名单和影响行检查，PostgREST 通过已有列权限和 RLS 执行 |
| RPC | home 和 profile 的家庭操作，item-form 的 create_stock_atomic，item/trash 的回收站，plan-form 的 save_med_plan_atomic，medication 的 transition_dose 和 cancel_plan_atomic | API 转发到同名 PostgREST RPC，沿用原事务 |
| 漏服定时任务 | sql/04-cron-jobs.sql；sql/13 为历史预案 | 本地 API 的定时器调用私有 SQL 函数，复用 04 的更新语句，任务角色只能执行指定函数 |
| AI 拍照与扫码 | utils/vision.js、item-form、item、scan | 本地 AI 显示降级提示，允许手动输入；原生扫码仍走 wx.scanCode |
| 导出 | utils/export.js、pages/profile/profile.js | 原有表查询、家庭权限和本地文件写出 |
