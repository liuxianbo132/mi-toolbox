# API 与身份认证

| 入口 | 用途 |
| --- | --- |
| GET /health | 检查 PostgREST 就绪状态 |
| POST /auth/development | 开发环境通过配置显式启用，接受固定账号 a 或 b，为虚构用户签发 12 小时 JWT |
| GET /data/{table} | 接受 PostgREST 的查询参数，支持关联查询、过滤和分页 |
| POST、PATCH、DELETE /data/{table} | 受资源白名单、数据库权限和 RLS 约束的写入 |
| POST /data/rpc/{function} | 调用白名单中的业务事务函数 |

JWT 由 Fastify 和 PostgREST 两次验证，固定 audience 为 mi-toolbox-local。签入 JWT 的角色为 authenticated，sub 取自两个预置账号。通过白名单的请求只转发到配置好的 PostgREST。服务以生产模式启动时，测试登录路由不注册。

小程序通过 `utils/backend-environment.js` 选择适配器。现有正式 AppID 继续走 WorkBuddy。专用测试 AppID 仅在开发者工具的 develop 版本中使用本地地址，其他场景会提示使用开发者工具。本地会话使用单独的存储键，到期后可重新登录。 `utils/local-api-client.js` 使用 wx.request，复用现有页面和数据访问层的调用约定。
