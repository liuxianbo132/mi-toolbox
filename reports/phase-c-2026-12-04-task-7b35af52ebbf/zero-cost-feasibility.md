# 小咪工具箱 V3.1 阶段 C 零成本部署可行性

2026-12-04 北京时间 · `task_7b35af52ebbf` · 待大内总管终审

**可行性与决定。** 本轮新增云服务费用 ¥0。推荐沿用独立 Fastify + PostgREST + PostgreSQL，在现有 Windows Docker Desktop 上准备环回隔离的 `STAGING-LOCAL`。免费 cpolar 缺少家人试用所需的稳定入口，CloudBase PG 免费体验资格及接入能力依赖账号，云托管另有按量门槛。现有 LOCAL 两项探活均为 503。当前完成只读评估和设计，Gate 1、Gate 2 均待验收。

## 1. 环境标识与本轮证据

首次工具操作为本机只读环境采集。以下为同一执行窗口的输出摘录，公网 IPv6 仅保留存在性。

| 检查 | 实际结果 |
| --- | --- |
| `hostname` / `$env:COMPUTERNAME` | 均为 `DESKTOP-B65HV5J` |
| `Get-Location` | `D:\Code\Project\mi-toolbox` |
| `Get-NetIPConfiguration` | 以太网 `192.168.5.39`，默认 IPv4 网关 `192.168.5.1`，有全局 IPv6。Default Switch `172.27.80.1`，WSL `172.28.160.1`，VMnet1 `192.168.81.1`，VMnet8 `192.168.10.1`（网关 `192.168.10.2`），vgate0 `172.30.205.15`。WLAN、以太网 2、蓝牙为 `169.254/16` 链路本地地址 |
| `git branch --show-current` / `git rev-parse HEAD` | `feat/backend-migration` / `b479e099dfbae7a5eb1a0391e42cfd9c951b7dbb` |
| `git status --short --branch` | `## feat/backend-migration`，既有 `?? docs/migration/10-devtools-persistence.md`、`?? reports/`，无已跟踪文件改动 |
| `docker context show` / `docker info` / `docker compose version` | `desktop-linux` / `docker-desktop 29.10.1 linux` / `v5.8.1` |
| `docker compose ls` / `docker ps` | Compose 仅表头，`docker ps` 无运行容器。加 `--all` 看到 8 个已退出项目，包含阶段 A、B 和 QA-005 |
| `wsl --status` / `wsl --list --verbose` / `wsl --version` | 默认发行版 `docker-desktop`，默认版本 2，仅列 `docker-desktop Running 2`。WSL 版本 `3.0.5.0`，内核 `6.18.58.1-1`。 `WslService Running`、`LxssManager Stopped` |
| `Get-NetTCPConnection -State Listen`（目标端口） | `127.0.0.1:3000` PID 3424 `node`，`127.0.0.1:45433/45434` PID 11768 `postgrest`，未见 TCP 45432 监听 |
| 环回 HTTP GET（禁用代理，5 秒超时） | `127.0.0.1:3000/health` → 503、`{"ready":false}`。`127.0.0.1:45434/ready` → 503。未排查 503 根因 |

**环境判定为 LOCAL。** 机器、工作区、Docker context、进程和监听相互吻合。该机此时没有运行隔离的 `STAGING-LOCAL` 项目。本任务未指定可验证的 `STAGING-PUBLIC` 或 `PRODUCTION` 目标。后续操作前复核主机、Compose 项目、数据卷、目标域名与资源归属，任一关键目标不匹配或无法确认则标记 `UNKNOWN`，停止写入和公网动作。

**历史证据。** 阶段 B 的环回 HTTPS、自签叶证书显式信任、JWT 拒绝和两组合成家庭隔离有报告与日志。12 月 4 日 12:21 同机受控重启，物品 25、批次 26、用药计划 13 读回一致，两个探活当时是 200。此次 503 作为新现场记录并列保存。真机写入重启、STAGING 备份恢复、公开 CA、真实微信身份与移动网络均无本轮通过证据。 [阶段 B](../phase-b-2026-12-04-task-e4f9a7a9546c/phase-b-report.md) · [阶段 C 前置报告](../phase-c-2026-12-04-task-33c08ebc68ef/phase-c-report.md) · [受控重启证据](../persistence-recheck/manual-controlled-restart/controlled-restart-pass.md) · [本地接口契约](../../docs/migration/09-api-and-startup.md) · [迁移交接](../../docs/briefs/2026-12-01-migration-handoff.md)

## 2. 方案比较

改造成本按当前代码、兼容性测试量和运维面估算。所有方案本轮实际新增采购与云账单同为 ¥0，表中列的是采用后的费用条件。

| 方案 | 实际费用与计费条件 | 域名稳定性 | 微信兼容性 | 改造成本 | 风险 | 是否推荐 |
| --- | --- | --- | --- | --- | --- | --- |
| Windows + Compose，仅环回 `STAGING-LOCAL` | 复用现有机器和环境，预计新增服务费 ¥0，仍占用本机时间与资源 | 固定环回入口 | 开发工具和模拟认证可验，外部手机正常校验待别的入口 | 低到中，主要为环境分流及真实认证接口设计和模拟验收 | 本机资源与 503 待复核，证据仅覆盖本地 | **现在推进** |
| Compose + cpolar 免费 HTTPS | 免费隧道 ¥0，官价页列 1 Mbps；固定地址、自定义域名、端到端 HTTPS 属付费权益 | 随机地址约 24 小时换址，依赖 Windows、网络和隧道在线 | 实际子域名备案、微信接受、系统证书链和移动网均未核实 | 接入工作量低，更新合法域名及重新验证的运维成本高 | 白名单失效、未知移动网可达性、服务意外暴露 | **排除为家人试用入口** |
| CloudBase PG 免费体验，仅数据库或限定功能验证 | 公示 ¥0/月、3,000 点/月；免费资格、实例能力、可用连接路径待确认；超限会停服 | 平台环境 ID 和服务地址受环境生命周期约束 | 小程序 SDK 有入口，完整 Fastify 路径需另外有可用服务入口 | 中到高，平台角色、身份、迁移 DDL 与 RPC 都需验证 | 无免费回档、配额、平台绑定、独立 PostgreSQL 路径可能受限 | **保留纸面备选** |
| 腾讯云侧 CloudBase PG + 云托管 `callContainer` | 云托管专用文档要求开启超限按量；可能产生 CPU、内存、出流量等费用，零账单无法保证 | 按环境和服务路由，可关公网入口 | 关联小程序后专用链路免 `request` 域名，后端身份另行验证 | 中到高，需镜像、鉴权、下游数据路径和前端传输适配 | 独立计费、冷启动、平台私网和定时任务限制 | **本轮排除启用** |
| 微信云托管 `callContainer` | 官方说明首环境有 3 个月免费额度，超限或到期按量扣费；本账号资格未知 | 按环境和服务路由 | 专用链路，官方文档确认该产品可直接取得用户信息，仍须校验身份来源 | 中到高，PG 能否与目标服务私网连接待查 | 免费额到期和超限扣费、跨产品关联、恢复路径 | **本轮排除启用** |
| 既有授权主机 + 既有合规测试子域名 | 当前无可核验资产和费用，后续只有在主机、域名、证书和维护无新增采购时才可按新增 ¥0 评估 | 可固定，取决于所有权、DNS 和续期 | 系统信任 HTTPS + 平台接受的合法域名具备理论路径 | 中，保留独立栈，完成 Phase C 认证、安全与发布准备 | 可用资产缺失，审批及移动网验收待补 | **有条件的首选公网候选，单独审批** |

## 3. cpolar 免费 HTTPS

- **域名、有效期及证书。** 官方入口提供 HTTP 隧道对应的 HTTPS 公网 URL。免费地址是厂商域名下的随机子域名，官方示例有 `<random>.cpolar.top`、`<random>.r2.vip.cpolar.cn`，选区会影响形式。文档说明免费地址会在约 24 小时内变化，缺少固定租约和重连后保持原地址的承诺。边缘 HTTPS 省去用户配置公网证书的步骤。端到端 HTTPS 列为付费权益。本轮只有文档证据，实际域名租期、证书签发者、SAN、完整链、到期和 TLS 版本无目标可验证。 [cpolar 官方文档](https://www.cpolar.com/docs) · [Windows 官方示例](https://www.cpolar.com/blog/cpolar-quick-start-tutorial-windows-series) · [免费域名形式](https://www.cpolar.com/blog/just-a-few-lines-of-code-integrate-the-most-powerful-open-source-customer-service-sdk-into-your-web-experience-and-its-truly-amazing) · [套餐](https://svip.cpolar.com/pricing)
- **备案与微信白名单。** 微信要求 `wx.request` 配置 HTTPS 服务器域名并通过适用的 ICP 备案校验。以实际 FQDN 登记，采用默认 443 时 URL 省略端口。备案关联、运营方授权与目标子域名被具体 AppID 接受均须逐一确认。厂商父域名状态不足以证明实际分配的子域名能通过，对海外节点的备案说明也不免除微信白名单。换址会中断现有请求，需要同步更新域名配置和客户端路由。系统须信任证书，证书域名、有效期、完整链必须匹配，iOS 有 ATS 相关要求。开发工具跳过校验无法代表真机。 [微信网络规范](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html) · [腾讯云备案域名要求](https://cloud.tencent.com/document/product/243/18905) · [接入备案](https://cloud.tencent.com/document/product/243/37403)
- **移动网与退出条件。** cpolar 官档列大陆节点，无法证明特定手机号、地区、运营商和域名的可达性，免费端也无可用的项目 SLA 证据。审批后才可针对明确授权的独立目标核对 DNS、443/SNI、证书、微信后台接受，以及 iOS 和 Android 的 Wi-Fi、实际参与者的 4G/5G。记录运营商、时间、冷启动和重连，稳定性还需在地址保留窗口复测。无固定地址、合法域名无法登记、系统拒绝证书或参与者移动网失败，任一项就停止采用该入口。此轮无注册、隧道、终端 CA 或端口映射操作。

## 4. CloudBase PostgreSQL 与云调用

**账号与费用。** 仅以未登录公示资料评估。当前账号是否符合兑换条件、是否有有效免费环境、微信侧首环境资格、续费状态、账号账单及特定环境能力均无法确认。中国大陆价格文档列每个云开发账号用一次性兑换码领取一个免费体验环境并共享 3,000 点/月，已有免费环境时不能并行领取。免费环境公开规则不支持开启按量或购买资源包，额度耗尽可停服，微信发布和到期有各自的失效规则。腾讯云侧体验版的六个月手动续期规则不能套用微信体验入口。云托管限制页单独要求超限按量，关停按量会导致服务停用。微信云托管的三个月赠送额度仍存在超额扣费风险。费用外显晚于用量产生，告警、缩容到 0 和关闭公网入口都无法给出零账单保证。 [PG 计费与规格](https://cloud.tencent.com/document/product/876/127357) · [超限停服和到期规则](https://cloud.tencent.com/document/product/876/136006) · [云托管专用限制](https://docs.cloudbase.net/run/limitation) · [微信云托管计费](https://cloud.tencent.com/document/product/876/113602)

**估算与差异。** 官方 PG 计费正文所见 342 点/核时、0.5 点/GB 时，公示购买页的另一份报价表列 587 点/核时、3.68 点/GB 时。两处报价口径未能在未登录状态下统一。仅按前者并且只计数据库 CPU，3,000 点约相当于 8.77 核时，不能当成容器可运行时长，存储与调用会共享配额。付费 SKU 的活动价、地域价格、版本和真实账单以目标订单和后台为准。投入前需要所有者提供匿名化的适用套餐、目标地域、计费开关、结算规则和用量项说明，任何需要付费、开按量或无法确认费用上限的操作留待单独决策。 [计费文档](https://cloud.tencent.com/document/product/876/127357) · [官方价格页](https://buy.cloud.tencent.com/price/tcb) · [资源点 FAQ](https://docs.cloudbase.net/quick-start/resource-point)

| 组件或能力 | 兼容判断与验收点 |
| --- | --- |
| Fastify | 云托管可运行 Node 容器，保留 `/data/*` 白名单及接口契约，重做入口、端口绑定、健康检查、私网依赖、任务部署。验证缩容到 0 的启动和超时，以及多副本下调度幂等。普通免费云函数限制与长驻 Fastify 进程模型不同。 |
| PostgreSQL | 新 PG 模式提供 SQL、事务、约束及协议连接。确认实际版本与当前 PG 17 SQL 兼容、目标网络路径、SSL、连接数、连接池、导出权限和扩展权限。文档支持协议直连，免费 SKU 下外部 PostgREST 连通性、连接池与角色能力待实际验证。 |
| PostgREST / RPC | 托管 REST 基于 PostgREST。验证允许暴露的 schema、`/rpc` 函数、参数/响应、错误映射、权限和事务，保留入库、库存消耗、用药打卡、回收站契约。现有初始化会创建角色和 `auth.uid()`，不能原样执行于平台预置角色及受保护的 `auth` schema。 |
| JWT / RLS / `auth.uid()` | 官方 PG 认证通过 JWT claims 和文本 `sub` 驱动 `auth.uid()`，与本地模型语义接近。Fastify 自签 JWT 能否进入托管 PostgREST、平台发行者和 audience 是否可对接均待验。直连 PostgreSQL 不会自动带入终端用户 JWT。用普通业务角色跑两户和未登录测试，管理角色及 `service_role` 的 BYPASSRLS 权限不得用于业务代读写。 |
| `pg_cron` / `pgcrypto` | CloudBase PG 的官方支持清单含 `pg_cron 1.6`、`pgcrypto 1.3`。需在目标套餐验证实际可创建、预加载参数、作业角色、时区、失败告警和冷启动补跑。本地基线通过独立受限任务角色和 Fastify 调度实现漏服处理，保持可移植。采用平台 cron 时只启用一个调度器，用同一私有业务函数并回归重复执行。 |
| `wx.cloud.callContainer` | 需 `wx.cloud.init`、关联的测试 AppID 和环境 ID，以 `X-WX-SERVICE` 指定已部署容器。专用链路可关闭公网访问且无需配置 `wx.request` 域名。腾讯云侧云托管官方文档注明当前无后端直接取 OpenID 的能力。保留 `wx.login` 和服务端交换，再验证 Bearer 透传。微信云托管的身份头仅在受信平台私有入口校验后使用。 |
| 前端与独立部署 | 保留 Fastify 时，改为独立 transport adapter，验证 path/query、方法、Bearer、错误码、401 重登、超时及幂等，不动业务页面契约，工作量中等。改用托管 SDK 直连则要重做会话和数据适配器、RPC 调用以及权限回归，工作量高。继续维护独立 Compose 与 SQL 迁移路径、Logical dump 和测试矩阵，平台适配作为独立选项。 |

[CloudBase PG 概述](https://cloud.tencent.com/document/product/876/140681) · [数据库连接](https://docs.cloudbase.net/database/postgresql/connecting-to-postgresql) · [PG 身份与角色](https://docs.cloudbase.net/authentication-v2/auth/auth-pg) · [直连授权模型](https://docs.cloudbase.net/en/database/postgresql/authorization-model) · [扩展支持](https://docs.cloudbase.net/database/postgresql/supported-extensions) · [云托管 Node 容器](https://docs.cloudbase.net/run/introduction) · [小程序云调用](https://docs.cloudbase.net/run/develop/access/mini)

## 5. 零公网准备与放行步骤

1. **复核 LOCAL 与测试边界。** 阶段 A 责任人先确认 45432 的服务归属和状态，复验两个探活及最小业务断言。STAGING 实施使用独立 Compose 项目、内部网络、独立 PG 17 数据库和命名卷、迁移/登录映射/PostgREST/作业最低权限角色、专用 JWT 签名配置。命名唯一且校验卷和库归属，仅代理绑定 `127.0.0.1` 的空闲专用端口。按 Phase B 验证环回 TLS 1.2/1.3，测试信任限制在客户端进程。当前 LOCAL 端口 `3000/45432/45433/45434` 不作为代理目标。STAGING 构建固化测试 AppID、允许的 envVersion、唯一 API origin 和会话键。AppID、配置或环境错误时启动或网络请求失败即止，验证缺少 WorkBuddy 回退和工件内的生产路由，含拍照等旁路入口。 [阶段 B 复跑说明](../phase-b-2026-12-04-task-e4f9a7a9546c/phase-b-report.md) · [现有环境分流](../../utils/backend-environment.js) · [登录入口](../../app.js)
2. **设计真实登录与模拟验证。** `wx.login` 取临时 code，`POST /auth/wechat` 提交；Fastify 依据固定测试 AppID，走服务端 HTTPS `code2Session`。凭证只由所有者授权注入。限制体积、频率、超时，禁重定向，遇到超时重新取 code。把 `(AppID, OpenID)` 映射到内部稳定用户 ID，私有 schema 中以带域分隔和版本的 HMAC 指纹做唯一约束，登记码限时单次消费，与映射事务提交。并发测试保证同一身份只创建一次，不跨 AppID 合并，注册链接与家庭邀请分开授权。只在 `STAGING-LOCAL` 接入内部模拟微信服务，产生明确标识的合成 OpenID，模拟正常、重复、过期、错误 AppID、限流和超时。执行后证据状态记为“模拟交换与映射通过”。真实微信认证只有在测试 AppID 的真实设备走真实微信上游并验证身份后才能记通过。 [微信登录](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html) · [当前 code2Session 文档](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html) · [阶段 C 设计](../phase-c-2026-12-04-task-33c08ebc68ef/02-staging-auth-design.md)
3. **验证授权与审计。** Fastify 限定签名算法，验证签名、`iss/aud/sub/iat/exp/role` 与当前用户启用状态，PostgREST 验签及 audience，必要时在数据库前置钩子核验 issuer。普通业务角色通过 RLS 与当前家庭成员关系授权。A、B 同户，C 异户，覆盖正常共享、直接 API 读写删、RPC 越权、家人移除及撤权后旧 JWT、并发邀约、错签名、过期、跨环境及缺失 token。测试路由 `/auth/development` 由应用禁用且代理拒绝。日志只留时间、环境、请求号、结果类、耗时和必要的脱敏主体标识。AppSecret、code、session_key、完整 OpenID、JWT、带凭证的出站 URL、请求体和真实家庭数据均不得进入日志或证据。 [数据库约束](../../docs/migration/03-database.md) · [现有 API 与身份契约](../../docs/migration/04-api-auth.md)
4. **备份与恢复。** 合成种子写入后以专用备份角色生成 `pg_dump -Fc`；记录哈希、时间、Git/镜像版本和目录保护状态。备份加密并限制 ACL。保存独立角色授权和迁移清单，不把凭证与备份绑在一起。加密备份恢复到另建的空库，使用 `pg_restore --exit-on-error --single-transaction`，检查行数、主键序列、家庭归属、批次总量、药物计划和剂量历史、RLS/RPC、漏服补跑与 API 回读。记录耗时和差异。另用同一次真机写入的记录 ID 做受控重启前后读回，不能与空库恢复证据混用。回退时先关独立入口，保留现场和备份，有兼容构建才切回。数据清理单独审批。 [QA-005 本地恢复](../../docs/migration/02-local-setup.md) · [阶段 C 回退清单](../phase-c-2026-12-04-task-33c08ebc68ef/03-deployment-checklist.md)
5. **经授权后预检真机。** 先确认测试 AppID、体验权限、固定域名或指定私有调用环境、费用上限、出站与 IP 白名单适用性。拿到明确目标后先查入口 DNS/TLS、SNI/SAN、完整链、到期与续期，校验微信后台接受及真实 `code2Session`。默认正常域名/TLS 校验下在 iOS 和 Android 分别覆盖 Wi-Fi 和蜂窝网络，至少两名真实身份预检登录，复验并发、断网、重登、撤权和跨环境拒绝。Gate 1 需当前本机复验、隔离 HTTPS、真实认证、安全用例、关闭开发登录和终审。 [微信网络规范](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)
6. **Gate 1 放行后跑真机业务。** 三个获批真实身份、两个虚构家庭覆盖家庭创建、邀请、同户共享、跨户 API 拒绝、成员移除，回归入库和批次原子性、编辑消耗、删除恢复、临期、模拟用药计划和打卡、重复请求、漏服、弱网、跨设备并发和重启回读。现场从 `app.json` 核对了 13 路由，目录依次为 `home`、`inventory`、`profile`、`scan`、`item`、`item-form`、`medication`、`plan-form`、`adherence`、`trash`、`allergy`、`locations`、`records`。逐页检查主流程、加载、空、错误和导航。扫码分开核对相机和商品查询，未获批的识别服务走手动录入。证据记录构建、设备系统、微信版本、网络/运营商、时间、请求号、合成数据 ID 与预期/实际。Gate 2 另需完整强制用例、恢复演练、无未修复 P0/P1、独立终审及所有者批准。 [页面清单](../../app.json) · 桌面《小咪工具箱-V3.1家人真机测试与双Bot协作方案》第 7、8、13 节。

## 6. 待大内总管终审

- 优先复核 503，审定 `STAGING-LOCAL` 认证接口与合成验收范围。此轮交付只写本报告，未改源码、现有配置或 Git 历史，未启用云服务、读取密钥、变更微信后台、访问 WorkBuddy 或生产、发布公网或执行真机测试。
- cpolar 免费入口停在方案评估。CloudBase PG 保留为备用方案，现有独立部署作为基线。仅当所有者另行批准且提供可核验的既有资源、计费边界和测试 AppID 后，才安排公网与真机前置验证。
- 微信官方网络页和新版 `code2Session` 页由本机只读 HTTP 获取，均返回 200，旧 `OpenApiDoc` 路径返回 404，报告已引用新路径。公开条款证据只覆盖文档，不涵盖具体账号、真实证书、隧道实测或外网真机。
