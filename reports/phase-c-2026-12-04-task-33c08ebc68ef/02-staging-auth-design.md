# C-02 / C-04 STAGING 环境与认证设计

## C-02 当前行为和隔离边界

| 当前证据 | STAGING 设计 |
|---|---|
| `backend-environment.js` 对未识别或不匹配的 AppID 选择 WorkBuddy。匹配 LOCAL AppID 时，仅在 `develop + devtools` 返回 `http://127.0.0.1:3000`，其他设备或版本的 API 基址为空。 | 在构建时固定环境、测试 AppID、允许的 `envVersion` 和 HTTPS API origin。首轮允许获批独立 AppID 的 `trial`。缺配置、未知构建、AppID 或版本不符时在网络初始化前阻断。 |
| `cloud.js` 只区分 local 与 WorkBuddy，其默认分支初始化 WorkBuddy SDK。 | STAGING 入口只打包独立 API 适配器。检查构建产物与拍照等旁路调用。每个请求限定同一批准测试 origin，遇到路由错误或网络失败直接返回错误。正式版本保持原 WorkBuddy 路由，生产验证采用静态检查或离线请求断言。 |
| `app.js` 检测到 `signInDevelopment` 就走开发登录，其余路径用 `wx.login` 并调用 WorkBuddy。LOCAL 会话存储键是 `mi_local_session_v1`。 | STAGING 适配器只暴露微信真实登录，使用独立会话键，包含环境和 AppID。过期、401 或用户退出使测试会话失效，重新获取 code。保留当前 `getSession` 与认证状态通知契约，覆盖并发登录、退出及迟到响应。 |
| `server/src/index.ts` 签发并验证固定 audience `mi-toolbox-local`，有效期 12 小时，源码没有签发或校验 issuer。业务入口要求非空 `sub` 和 `role=authenticated`，并转发同一 Bearer。 | 显式配置独立 STAGING issuer、audience、签名密钥和会话时长。Fastify 固定算法并验证签名、必需 claims、时效、issuer、audience、内部用户 ID 及角色。缺失配置时启动失败。建议试用 JWT 60 分钟，待评审确认。 |
| `compose.yaml` 给 PostgREST 设置相同 JWT 密钥与固定 `PGRST_JWT_AUD`，网关和数据库业务角色分开。开发登录仅在 `NODE_ENV=development` 与 `MI_ENABLE_DEV_LOGIN=1` 时注册。 | STAGING PostgREST 保持私网并使用同一测试验签密钥及 STAGING audience。若需第二层强制 issuer，实施匹配的 `db-pre-request` 检查，拒绝缺失或错误 issuer，并纳入负向验收。STAGING 设 `NODE_ENV=production`、`MI_ENABLE_DEV_LOGIN=0`，网关也拒绝开发登录。 |

独立部署项目、内部网络、库、卷、角色、密钥、备份和监控。迁移、登录身份映射、PostgREST、漏服任务使用各自最小权限，身份映射表放私有 schema。公网入口只接反代 443，内部 readiness、PostgREST、数据库和任务端点留在私网。外网依赖使用明确允许清单。上线验收以可复核配置、构建产物扫描和拒绝测试确认无生产连接。 [客户端环境](../../utils/backend-environment.js) · [客户端选择](../../utils/cloud.js) · [登录入口](../../app.js) · [会话实现](../../utils/local-auth.js) · [Fastify](../../server/src/index.ts) · [Compose](../../compose.yaml) · [PostgREST 16 自定义验证](https://docs.postgrest.org/en/stable/references/auth.html#custom-validation)

## C-04 接口与数据设计

1. **取临时 code**　小程序核对 STAGING 构建和运行环境后调用 `wx.login`。通过测试 HTTPS 提交 `POST /auth/wechat`，JSON 请求含 `code`，仅在首次登记时可选带授权用的一次性登记码。限制请求大小、频率和并发。服务端 AppID 由固定配置确定。网关、追踪、应用、HTTP 客户端均不记录请求体、鉴权头、出站查询字符串或上游原始响应。
2. **服务端交换**　Fastify 使用授权注入的测试 AppID 与凭证访问 `https://api.weixin.qq.com/sns/jscode2session`，强制 TLS，禁重定向，限制超时。无效或重复 code 返回 401。上游不可用返回 503，提示重新获取 code。超时后不自动重放同一 code。处理结果只使用必需的微信身份字段，`session_key` 即时丢弃。
3. **只在受控范围建立身份**　用测试 AppID 与微信身份构造稳定映射，建议持久化经独立 STAGING 密钥 HMAC 的身份指纹，输入采用无歧义编码，唯一约束覆盖 `appid, identity_fingerprint`。记录内部随机用户 ID、启用状态及审计时间。首次登记需经所有者预先批准，登记码单次消费、限时、存摘要，与映射创建在同一事务中，处理并发和重试。未授权或已撤回返回 403。准入通过后家庭仍通过现有创建或邀请流程分配，不随登录自动给家人角色。禁用账号在每次业务请求处检查，避免撤权后旧 JWT 继续有效。HMAC 密钥独立管理，轮换前需设计重新关联或带版本的迁移流程。生产身份表、UnionID 与既有家庭均不参与测试映射。
4. **签发并使用测试 JWT**　成功返回 `{ user: { id, name }, accessToken, expiresAt }`，继续使用现有 SDK 风格会话形状，`expiresAt` 为 Unix 毫秒。JWT `sub` 为内部稳定 ID，`role=authenticated`，另有 `iss`、`aud`、`iat`、`exp`。业务请求继续走 `/data/*` 白名单，PostgREST 按 JWT 身份与 RLS 验证家庭边界。失败只回通用错误码与请求号。考虑 400 格式错误、401 登录凭证无效、403 未授权、429 限流与 503 上游异常。 [现有认证契约](../../docs/migration/04-api-auth.md) · [微信登录交换流程](https://developer.cloud.tencent.com/article/2481825?policyId=1004)

| 阶段 | 执行项 |
|---|---|
| 需开发 | 独立构建分流、登录接口、服务端微信客户端、带唯一约束的事务迁移、准入与撤权、会话适配、验签和日志脱敏。复用现有 `/data/*` 与 RLS。 |
| 可先做的本地验证 | 用合成上游覆盖成功、重复 code、超时、未授权、撤权和两户数据隔离。校验缺失、过期、错误签名、错误 issuer/audience、错误角色，校验两个环境的测试 JWT 互拒。验证 STAGING 网络失败不启动 WorkBuddy、开发登录 404、构建与日志无敏感值。 |
| 需所有者授权 | 测试 AppID、真实凭证的授权注入、身份登记与参与者范围、主机出站、外部部署、体验版及合法域名等事项。 |
| 本轮不可测试 | 真机 code 的真实性、平台登录资格、目标主机出站、合法域名校验、真实微信身份跨户隔离、撤权和回退演练。 |
