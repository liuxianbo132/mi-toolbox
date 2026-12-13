# 小咪工具箱（mi-toolbox）RC6 分层交付验收报告

- **日期**：2026-12-13 / 2026-12-14
- **仓库与基线**：`D:/Code/Project/mi-toolbox`，分支 `feat/backend-migration`，基线提交 `b479e099`（工作区增量修改未提交/未推送，留待最终 Git 审核提交；已建安全快照 `D:/Code/_snapshots/mi-toolbox-rc6-20261213-221413`）
- **终版服务器交付包**：`D:/Code/mi-releases/rc6-final-20261214.tgz`
  - `RELEASE`：`b479e099dfba-rc6-ac2bad201be2`（66 文件）
  - `SHA256`：`2a07d838e701609c622f2c757ecf6ed2b66cf533afeb1688e2f4206b4d00f43e`
- **执行与验收说明**：由大内总管（Codex）、二傻子（CodeBuddy）、内务长卿（Gemini / Antigravity）三方接续推进；大内总管与二傻子先后触发限额后，由老板授权内务长卿完成最后阶段容器实跑、正式脚本回归、安全补丁、终版打包及文档收口。

---

## 一、分层验收结论（严格区分 A / B，不得混淆）

### A. 本机开发交付验收：**可执行项已全部完成并实测通过（待大内总管恢复或老板拍板做 Git 逻辑提交）**

| 维度 | 状态 | 实测证据 |
|---|---|---|
| **A01 恢复点与保护** | **VERIFIED** | `D:/Code/_snapshots/mi-toolbox-rc6-20261213-221413` 9 项哈希校验通过 |
| **B01/H01 独立后端与迁移原子性** | **VERIFIED** | `docs/evidence/2026-12-13/rc6-container-drills.txt`（Drill A：19 失败回滚 18+19 零残留；Drill B：干净建库 1–19、幂等复跑、`/health={"ready":true}`） |
| **B02 合成数据与附件迁移回归** | **VERIFIED** | `docs/evidence/2026-12-13/b02-verify-csv-restore.txt`（`verify-csv-restore.mjs` 12 表双次一致、漂移拒绝、`sharp` JPEG 字节级回读、错绑/冲突拒绝、历史成员计划保留全通过）；生产数据未迁移（见 B03） |
| **G01 安全、撤权与运行级恢复证明** | **VERIFIED** | `docs/evidence/2026-12-13/g01-p0-1-drill.txt`（12/12）、`g01-p0-1-concurrency.txt`、`rc6-container-drills.txt`（无证明拒/历史 `run_id` 拒/有效旧令牌退出码 3/失效令牌 401 写入后加固 13/13 `PASS`）、`audit-workspace.mjs`（0 凭据泄露） |
| **H01 回滚身份与交付包** | **VERIFIED** | `h01-identity-entry-selftest.txt`（7/7）、`D:/Code/mi-releases/rc6-final-20261214.tgz`（66 文件，含 `sql/19`、加固脚本、`restore-probe.mjs`） |
| **E01 UI / 视觉与小咪 IP** | **VERIFIED（390×844）** | `docs/orca/GEMINI-UI-REVIEW.md`（独立库 `mi-shots-iso` `rc6d-390-*`、`states-rc6d-390-*`、`states-rc6d-390-item4` 13 页 + TabBar 全部签署通过；旧 `rc6c-375-*` 已作废仅留审计；375×812 修后对照列非阻塞可选） |
| **J01 全量静态与单元回归** | **VERIFIED** | `docs/evidence/2026-12-13/final-verify.txt`（153/153 静态与素材、前端接线 48/48、CSV 47 例、加密 6/6、`server` 构建、初始化事务 6/6、结构摘要模型 12/12 全绿） |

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
