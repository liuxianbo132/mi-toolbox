# 小咪工具箱（mi-toolbox）RC6 分层交付验收报告

## 2026-12-14 大内总管独立验收 · r4

本机开发交付通过，限私有候选。家庭试用未放行。20 项中本机 16 项通过，外部 4 项阻塞，失败 0，延期 0。下方早期记录保留供追溯，以本节为准。

|阶段|通过|阻塞|
|---|---|---|
|接管与迁移|A01、A02、B01、B02|B03 生产导出|
|登录、业务及视觉|C01、D01、D02、D03、E01|C02 域名和 HTTPS|
|工程验收|F01、G01、H01、I01、J01、K01、L01|无|
|真实环境|无|X01 双机、X02 部署与连续 72 小时|

工作区 D:/Code/Project/mi-toolbox，feat/backend-migration，HEAD 7b5377d7defe7d2901142331c933b731e08fc3ec。手册、台账、报告和新增证据未提交。本次终审未推送。服务包版本 7b5377d7defe-rc6-89241bc06afc。交付目录 D:/Code/mi-releases/private-rc6-r4-85d3a976/，DELIVERY.sha256 自身摘要 7b1d0903901afc75821ad97bd3a9065f2419857bd0be3830f041a104b1a5ba9b。已复算五个文件摘要。

- 恢复项目 mi-recovered-i01-cc37363897fe 的 127.0.0.1:55213/health 返回 ready，数据库健康。故意保留过期证明拒绝切流状态。按 docs/DEPLOYMENT.md 设置独立目录、项目及 mi-codex:rc6-20261214 后执行 bash scripts/ops.sh deploy 和 bash scripts/ops.sh check，勿用旧示例标签。恢复使用宿主包 sql/drills/2026-12-13-restore-hardening.sql（ed3f1ceb），勿用镜像内旧副本。
- docs/evidence/2026-12-14/ 下 final-verify-20261214.txt 记录静态 153、路由 48、CSV 47、加密 6 项通过。i01-binding-independent.txt 记录两次续验各 13/13。i01-v17-independent.txt 记录合成 v17 升级至 19、15 表及权限、故障回滚和 900/901 秒分界。scripts/migrate-workbuddy-csv.mjs、scripts/prepare-attachments.mjs 仅验合成数据。生产数据和身份映射未取得。
- r4-delivery-independent.txt 记录镜像筛查。PostgreSQL 发行层含默认测试私钥，JWT 依赖含示例令牌。两套隔离数据库 SHOW ssl 均为 off，路径为 server.key、server.crt。未见业务凭据命中。仅限私有环境，禁止公开分发或信任内置证书。目标网关须另验 TLS。
- 12 月 13 日误用历史联调库，写入合成样本、轮换三个家庭邀请码并应用 SQL 15、18。原库冻结，旧图作废。越界清理时日志有两条卷移除通知，卷名与内容无法确认，不能排除损失。见 docs/evidence/2026-12-13/prune-incident.txt 和 docs/evidence/2026-12-14/mi-family-trial-boundary-verification.txt。未授权清理保留资源。


- **日期**：2026-12-14（全权接管收尾更新）
- **仓库与基线**：`D:/Code/Project/mi-toolbox`，分支 `feat/backend-migration`，统一候选镜像 `mi-codex:rc6-20261214`（`sha256:28cfe4829ba68bb7bdace002ec7f579e185fd198a4d6e62ef767c6f30a5ad973`）
- **终版服务器交付包**：`D:/Code/mi-releases/private-rc6-r4-85d3a976/rc6-final-20261214-r4.tgz`（113287 字节，保留前版归档包）
  - `RELEASE`：`7b5377d7defe-rc6-89241bc06afc`（66 文件，`SHA256SUMS` 逐项匹配）
  - `SHA256`：`7c4609b88864d3369e976d441ad26691205baa121d466bea52aa0e9840c6fe72`
- **执行与验收说明**：由大内总管（Codex）、二傻子（CodeBuddy）、内务长卿（Gemini / Antigravity）三方接续推进；大内总管与二傻子先后触发限额后，由老板授权内务长卿完成最后阶段容器实跑、正式脚本回归、安全补丁、终版打包及文档收口。

---

## 一、分层验收结论（严格区分 A / B，不得混淆）

### A. 本机开发交付验收：**16/16 本地开发与工程任务已全部 VERIFIED（可签收）**

| 维度 | 状态 | 实测证据 |
|---|---|---|
| **A01/A02 恢复点与清点** | **VERIFIED** | `D:/Code/_snapshots/mi-toolbox-rc6-20261213-221413` 9 项哈希校验通过；路由矩阵 13 页 / 6 组件 / 211 绑定 |
| **F01/G01 Docker 恢复与边界核查** | **VERIFIED** | Docker Desktop 29.10.1 恢复就绪；`docs/evidence/2026-12-14/docker-inventory.txt`；`mi-family-trial-boundary-verification.txt` 只读核查确认 `initialized={1,14}` 与 SQL 15/18 漂移及 2 条 `devtools-*` 身份并永久冻结 |
| **B01/H01/J01 统一镜像与全链路集成（含 SQL 19）** | **VERIFIED** | `mi-codex:rc6-20261214` 跑通 `verify-family-wechat-integration.mjs` 11/11 全绿（`docs/evidence/2026-12-14/integration/bdfa9a36/RESULT.json`，新库与升级均 `{1,14,15,16,17,18,19}`）+ `test-image-identity.sh` 8/8 + `rc6-container-drills.txt`（19 失败原子回滚） |
| **I01 `recover-new --resume` 续验闭环** | **VERIFIED** | `docs/evidence/2026-12-14/i01-recover-resume-drill.txt`：缺证明拒（exit 3 + 指引）→ 有效令牌拒（exit 3，0 行）→ 失效令牌 401 写入 + `--resume` 13/13 PASS（RTO 43.9s，单次轮换）+ 照片 SHA-256 字节回读一致 |
| **B02 合成数据与附件迁移回归** | **VERIFIED** | `docs/evidence/2026-12-13/b02-verify-csv-restore.txt`（`verify-csv-restore.mjs` 全通过）+ CSV 47/47；生产数据未迁移（见 B03） |
| **E01 UI / 视觉双尺寸闭环** | **VERIFIED（390×844 + 375×812）** | `docs/orca/GEMINI-UI-REVIEW.md`（`mi-shots-iso` `390×844` + `mi-shots-375b` `375×812` v2 43/43 全通过，修闭 5 项界面细节） |
| **服务器选型评估** | **VERIFIED** | `docs/SERVER-EVALUATION.md`（GCE vs VMware vs 国内 2C4G 轻量云全面对比） |

### B. 真实环境家庭试用放行：**未放行（受真实外部条件阻塞，均已收口至 `docs/MANUAL-HANDOFF.md`）**

1. **X01 真机验收（BLOCKED）**：需双台真实手机与双微信账号，在关闭调试模式的正式体验版完成登录、邀请共享、跨家庭隔离、真实相机/扫码与订阅消息实操。
2. **X02 目标服务器部署与 72 小时观测（BLOCKED）**：需开启目标 VMware `mi-home-server` 并分配维护窗口，使用 `rc6-final-20261214-r4.tgz` 执行实际部署、宿主机重启恢复与真实连续 72 小时稳定性观测。
3. **C02 域名 / HTTPS / 微信合法域名（BLOCKED）**：需真实域名 DNS、TLS 证书及微信公众平台后台白名单配置。
4. **B03 WorkBuddy 生产数据出口（BLOCKED）**：旧云服务暂停导致真实生产 CSV 与身份映射暂不可得；如同意全新环境家庭试用，须由老板明确确认（不与真实历史迁移混淆）。

---

## 二、本轮最后收口修复的 3 处实测问题

1. `scripts/restore-probe.mjs`：补齐 `--project` 与 `--method` 严格字符白名单校验防止 SQL 注入；消费 `fetch()` 响应体并改用 `process.exitCode` 正常返回，修复 Windows Node 24 下退出码 3 触发 libuv 断言崩溃的问题。
2. `scripts/verify-csv-restore.mjs`：补齐缺失的 `import { createRequire } from 'node:module'`，正式脚本在独立合成库完整跑通。
3. `scripts/package-server.mjs`：自动识别 Windows 自带 bsdtar 与 Git Bash GNU tar，避免 PowerShell 下打包报 `/d/...` 路径错误。

---
外部验收按 docs/MANUAL-HANDOFF.md 执行。
