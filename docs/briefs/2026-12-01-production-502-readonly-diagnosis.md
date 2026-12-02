# 给 Codex：生产应用登录 502 排查结论（2026-12-01）

## 结论（已证实）

**根因是生产应用资源点耗尽，不是网络故障、不是会话状态问题、不是代码问题。**

权威证据：`workbuddy_cloud_service` 的 `inspect`（后端实时状态）显示：

| 应用 | applicationId | billingStatus | lifecycleState |
| --- | --- | --- | --- |
| **小咪工具箱（生产）** | `wbapp_r53cbHLLmYxU6r3LT4wbA6` | **`credits_exhausted`** | `active` |
| 小咪测试库 | `wbapp_aISKVHWdNbJs6OUmKDenQv` | `normal` | `active` |
| 小咪旧版演练 | `wbapp_TVXaCsdnQrug7Fko8nusNQ` | `normal` | `active` |
| 小咪快照演练 | `wbapp_Z6YQTtMJ2Ib25ZCa34F16n` | `normal` | `active` |
| 小咪生产备份演练 | `wbapp_kyfZcZaMB9gxWCGhuN3u4x` | `normal` | `active` |

五个应用里只有生产是 `credits_exhausted`。这不是本地 manifest 推断，是后端实查。

## 对照验证（同一工具、同一时刻 2026-12-01 21:14 +08）

| 目标 | mode=read 单条 SQL | 结果 |
| --- | --- | --- |
| 生产 `r53cb` | `SELECT current_database() AS db_name;` | ❌ `401 ACCESS_TOKEN_INVALID`，`requestId: cc092427-e254-43eb-aea8-6b39ade983a2` |
| 测试库 `aISKV` | 同上 | ✅ `{"db_name":"postgres-efpalp4y","checked_at":"2026-12-01T21:14:39+08:00"}` |

生产库的 token 已失效，测试库正常——与 `credits_exhausted` 完全吻合。

## 网络层排除

| 检查 | 结果 |
| --- | --- |
| DNS 解析 `mp-api.app.workbuddy.host` | 正常 → `49.233.240.214` |
| 直连 TCP/HTTPS | 正常，`connect=0.001s`，HTTP 404（根路径无内容） |
| 经本机 7890 代理 | 正常，`connect=0.001s` |
| 精确端点 `/cloud/auth/v1/token` | HTTP 404（GET 无 body 的预期响应，非超时） |

网络通路是好的。截图里的 `net::ERR_CONNECTION_TIMED_OUT` 是 downstream 服务因配额暂停后，网关侧表现出的超时/502 症状，不是链路断了。

**这是我第一轮判断的错误**：我最初看到 `ERR_CONNECTION_TIMED_OUT` 就说"跟配额无关"，那是只看网络层的过早结论。curl 通只能证明链路通，证明不了服务端愿意服务。以 `billingStatus` 实查为准。

## 与历史数据的吻合

11-28 诊断报告记录：`8228 / 10000`（82.3%），并给出估算"剩余 1772 点 ÷ 914 点/天 ≈ 约 2 天耗尽"。到 12-01 是第 3 天，**与资源点耗尽的时间线吻合**。

注意表述边界：当时的一小时双读数 MD5 完全一致，所以"日耗 914 点"是估算不是账单级证实；但今天的 `credits_exhausted` 是后端权威状态，无需再靠估算。

## 影响范围（比 Codex 问的更宽）

不只是"旧会话续期"。`/cloud/auth/v1/token` 是刷新和登录共用的端点，配额暂停后：

| 场景 | 状态 |
| --- | --- |
| 旧会话自动续期 | ❌ 502 `server_error`（截图实测） |
| 微信重新登录 | ❌ 同一端点，同样受影响 |
| 数据库读写 | ❌ `401 ACCESS_TOKEN_INVALID`（21:14 实查） |
| 生产小程序整体 | ⚠️ 服务暂停；`lifecycleState=active` 说明数据未销毁 |

**结论：生产应用当前整体不可用，不是局部登录问题。**

## 最小恢复操作

1. **恢复生产应用的资源点**（充值或升级套餐）——这是唯一需要的动作。
2. 配额恢复后，token 端点与数据库访问会随服务恢复而恢复，**不需要改代码、不需要重建会话、不需要清缓存**。
3. 恢复后做一次只读验证：`inspect` 看 `billingStatus=normal` + 生产库 `SELECT current_database()` 成功 + 小程序「我的」页能拉到家庭数据。

## 授权要求

**配额恢复属于费用变更，必须用户本人确认，我未执行任何变更。** 本轮全部操作是只读（`inspect`、mode=read SQL、curl、DNS）。

## 日志层：我查不到的部分

我这一侧**没有按追踪编号查询网关/上游日志的工具**，无法直接读到这两个请求的 server_error 详情：

- `43d18877-4bce-49b2-838b-5688576d9657`（首次）
- `964cad8b-5e1d-497c-aa0a-b7f0c65bca5a`（重试）

查到的最深层是：`billingStatus` + DB 401。再往下的网关日志，需要平台支持用上述两个追踪编号查询。不过根因已经由 `credits_exhausted` 直接证实，日志主要用于确认 502 的具体转发路径，不影响处置决定。

## 给用户的最小建议

恢复付费额度即可，无需任何工程改动。若要避免再次猝死，可考虑设置资源点告警阈值（11-28 报告建议 90% 就动手），这属于后续运维决策。
