# 小咪工具箱（mi-toolbox）RC6 分层交付验收报告

- **日期**：2026-12-14（全权接管收尾更新）
- **仓库与基线**：`D:/Code/Project/mi-toolbox`，分支 `feat/backend-migration`，统一候选镜像 `mi-codex:rc6-20261214`（`sha256:28cfe4829ba68bb7bdace002ec7f579e185fd198a4d6e62ef767c6f30a5ad973`）
- **终版服务器交付包**：`D:/Code/mi-releases/rc6-final-20261214-r3.tgz`（112701 字节，保留前版归档包）
  - `RELEASE`：`bbdf1b9816b8-rc6-0a8328b53d9a`（66 文件，`SHA256SUMS` 逐项匹配）
  - `SHA256`：`064c34d385f67607736ded0df26802aa0481b224b5a4c3ef9fb888323787a135`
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
2. **X02 目标服务器部署与 72 小时观测（BLOCKED）**：需开启目标 VMware `mi-home-server` 并分配维护窗口，使用 `rc6-final-20261214.tgz` 执行实际部署、宿主机重启恢复与真实连续 72 小时稳定性观测。
3. **C02 域名 / HTTPS / 微信合法域名（BLOCKED）**：需真实域名 DNS、TLS 证书及微信公众平台后台白名单配置。
4. **B03 WorkBuddy 生产数据出口（BLOCKED）**：旧云服务暂停导致真实生产 CSV 与身份映射暂不可得；如同意全新环境家庭试用，须由老板明确确认（不与真实历史迁移混淆）。

---

## 二、本轮最后收口修复的 3 处实测问题

1. `scripts/restore-probe.mjs`：补齐 `--project` 与 `--method` 严格字符白名单校验防止 SQL 注入；消费 `fetch()` 响应体并改用 `process.exitCode` 正常返回，修复 Windows Node 24 下退出码 3 触发 libuv 断言崩溃的问题。
2. `scripts/verify-csv-restore.mjs`：补齐缺失的 `import { createRequire } from 'node:module'`，正式脚本在独立合成库完整跑通。
3. `scripts/package-server.mjs`：自动识别 Windows 自带 bsdtar 与 Git Bash GNU tar，避免 PowerShell 下打包报 `/d/...` 路径错误。

---

## 三、待老板或大内总管恢复后的最少后续动作

1. **Git 提交（可选）**：确认工作区变更无误后，按逻辑阶段提交到 `feat/backend-migration`（未授权前未自动提交或推送）。
2. **遗留临时容器清理（可选）**：本轮新起的 `mi-codex-rc6v` 与 `mi-codex-failv` 已全部清理完毕；此前阶段留下的临时容器（如 `mi-adopt-db`、`mi-recovered-h01*` 等）仍按冻结令保留未动，待大内总管或老板确认后统一处置。
3. **按 `docs/MANUAL-HANDOFF.md` 执行外部关卡**：目标机部署（X02）→ 域名与体验版（C02）→ 双账号真机验收（X01）→ 连续 72 小时观测。
