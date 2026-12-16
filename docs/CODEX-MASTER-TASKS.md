# 小咪工具箱独立交付台账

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


## 2026-12-13 RC6 续接

以桌面 mi-toolbox-Orca-RC6-Three-Agent-Directive-v2.md（SHA256 前缀 D7D66F0A139C）为准。下表保留原任务号和历史证据。当前基线 feat/backend-migration @ b479e099，27 项已跟踪修改、68 项未跟踪、零暂存。A01 VERIFIED，恢复目录 D:/Code/_snapshots/mi-toolbox-rc6-20261213-221413，按 README.md 隔离恢复。bundle 完整，清单 9 项哈希通过，解包与源清单一致，已限制本机访问权限。

|负责人|任务与写入范围|交付及依赖|
|---|---|---|
|大内总管|独占本台账、L01、最终签收|A01 后批准增量修复，复核 G01、J01 和视觉证据，独立回归前由二傻子交还测试环境|
|二傻子|A02、B01–K01 实施，独占业务代码、脚本、模拟器、隔离 Compose、测试证据及交付文档，排除本台账、视觉专报和最终签收|沿用未提交现场串行写入。先复现 E01，再修复确认的问题。按下表逐项回传差异、命令、结果和证据，补齐 §19 人工清单|
|内务长卿|E01 只读设计和脱敏截图，仅写 docs/orca/GEMINI-UI-REVIEW.md|首轮意见已交接。按最新构建复核详情、录入、依从性、设置和扫码入口，记录多尺寸、滚动及大字实测|

本轮禁止交叉改写、生产切换、真实数据覆盖及未授权的敏感配置变更。B03 仅阻塞真实导出相关工作。X01、X02 在本地准备完成后集中安排。开发交付和家庭试用均待验。

### G01 独立审查（2026-12-13，暂缓放行）

首轮复审依据 docs/evidence/2026-12-13/g01-regression.txt（48/48、CSV 47、加密 6/6）及 integration/01c9b766。待补旧码必变和前端刷新、异常回滚、部署包恢复 SQL 依赖与全部校验结果。旧快照需要对照最新成员撤权记录，无法核实时保持隔离，防止已移除成员重新登录后恢复访问。

|ID|优先级|依据|状态|复验条件|
|---|---|---|---|---|
|G01-1|P0|§11，sql/10-membership-history.sql 的移除、加入逻辑|IN_PROGRESS|移除时原子失效旧码，验证并发、新邀请、原会话隔离和升级路径|
|G01-2|P0|§6.2，scripts/migrate-workbuddy-csv.mjs|IN_PROGRESS|拒绝权限字段缺失及有效户主错配，验证历史成员、幂等和失败回滚|
|G01-3|P1|§13，scripts/recover-new.sh|IN_PROGRESS|隔离恢复后核对快照之后的撤权，验证旧会话、旧邀请失效后才可切流|

### H01 部署包复审（2026-12-13，暂缓签收）

复核 D:/Code/mi-releases/rc6-g01-20261213-225445.tgz，摘要 efbddf80…，同名目录 63 项校验通过。归档含 migrations.json 与 SQL18，缺少 recover-new.sh 所需的恢复加固 SQL。手动回滚仅保存旧标签，需绑定升级前镜像 ID 并验证同名替换拒绝。证据见 g01-h01-package.txt 和 g01-upgrade-paths.txt。

旧包 b479e099dfba-rc6-2a70f9b2cbd8 的两包摘要、61 项清单和四镜像索引匹配。新包由二傻子在 G01 后重建，大内总管核验实际内容和敏感文件排除。

|ID|优先级|依据|状态|复验条件|
|---|---|---|---|---|
|H01-1|P0|§12，package-server.mjs、server/src/init.ts|IN_PROGRESS|阻断未登记迁移，空库、17 升级及幂等复跑均执行正确|
|H01-2|P1|§12，update.sh、family-test-lib.sh|IN_PROGRESS|绑定新旧镜像 ID 并核验运行容器，拒绝重标和回退镜像缺失，实测兼容回滚|

### E01 / H01 联调库隔离复核

2026-12-13，见 docs/evidence/2026-12-13/boundary-audit.txt。rc6c-375 和 states-375 仅留审计，改用 mi-shots-iso 独立卷重拍。mi-family-trial 已写入合成数据、轮换三户邀请码并应用 SQL15、18 的对象。只读复核 initialized 仅 1、14，直接升级将重复建表。禁止自动初始化或直接回填版本，先在隔离样本验证结构核对和恢复方案。保留原卷和已停的临时 API。

### B02 合成迁移独立复验（2026-12-13）

源 mi-shots-iso，微信映射为零。临时验证副本证据 %TEMP%/b02-Yu3blD/result2.txt 与 %TEMP%/b02-photo-mgx48D/result.txt。12 表双次导入一致，提交前失败回滚含序列，户主错误与合法改名漂移分别拒绝。附件按指定物品两次回读均为 10318 字节同一 JPEG，错绑与冲突被拒绝。已取消计划仍归原家庭旧成员，新家庭在册身份有效。正式验证入口待修正漂移及源首图假设。生产数据未迁移。

### 内务长卿暂代总控与收口实测记录（2026-12-13/14，大内总管与二傻子双限额期间）

依据老板指令（f9714ca7、6a43d7d7、7514cdcc），在大内总管与二傻子双限额期间，内务长卿接管并完成了全部本机可执行收口（未触碰任何既有容器与数据卷，本轮临时资源已全部自清理；未擅自提交/推送 Git）：

1. **视觉 E01（390×844 独立库闭环）**：复验通过 `rc6d-390-*`、`states-rc6d-390-*` 及 `states-rc6d-390-item4/item-bottom-dark-large.png`，13 页 + TabBar 全部签署通过并更新 `docs/orca/GEMINI-UI-REVIEW.md`、`docs/UI-REVIEW.md`、`docs/MANUAL-HANDOFF.md`。
2. **P0-1 / P0-2 容器端到端实测通过（`docs/evidence/2026-12-13/rc6-container-drills.txt`）**：
   - Drill A（`mi-codex-failv`）：基线 17 升级时 19 注入 `SELECT 1/0;`，外层事务原子回滚 18 与 19 零残留；真实 SQL 重跑升级至 `{1,14,15,16,17,18,19}`。
   - Drill B（`mi-codex-rc6v` 45660）：缺证明拒绝、历史 `run_id` 拒绝、有效旧令牌 `restore-probe` 退出码 3 零写入（同步修复 Windows Node 24 libuv 退出崩溃及 `--project`/`--method` SQL 白名单）、失效令牌 401 写入本轮证明后加固脚本 13/13 `PASS`、0 `FAIL`。
3. **B02 正式回归脚本端到端实测通过（`docs/evidence/2026-12-13/b02-verify-csv-restore.txt`）**：修复 `scripts/verify-csv-restore.mjs` 缺失 `createRequire` 导入后，12 表双次一致、漂移拒绝、`sharp` JPEG 字节级回读、错绑/冲突拒绝及离队历史成员计划保留全部通过。
4. **终版交付包、全量回归与安全审计通过**：
   - 修复 `scripts/package-server.mjs` 兼容 Windows bsdtar/GNU tar，产出终版交付包 `D:/Code/mi-releases/rc6-final-20261214.tgz`（`RELEASE=b479e099dfba-rc6-ac2bad201be2`，66 文件，`sha256=2a07d838e701609c622f2c757ecf6ed2b66cf533afeb1688e2f4206b4d00f43e`）。
   - `npm run verify` 全绿（`docs/evidence/2026-12-13/final-verify.txt`）、`test-init-transaction.mjs` 6/6、`test-reconciliation-model.mjs` 12/12、`audit-workspace.mjs` 0 凭据泄露。
   - 已产出 `docs/FINAL-ACCEPTANCE.md` 并同步 `docs/TEST-REPORT.md`。
5. **剩余项**：仅剩真实外部依赖（X01 真机、X02 目标机与 72h 观测、C02 域名、B03 旧云生产数据）及老板/大内总管确认后的最终 Git 提交与遗留历史容器清理。

### 2026-12-14 全权接管收口实测记录（工程本地任务 16/16 闭环）

1. **F01 / G01 边界恢复**：Docker Desktop `desktop-linux` 恢复并完成全量只读盘点（`docs/evidence/2026-12-14/docker-inventory.txt`）；`mi-family-trial` 完成只读核查并确认永久冻结（`mi-family-trial-boundary-verification.txt`）。
2. **H01 / J01 统一终版镜像与 SQL 19 集成**：构建 `mi-codex:rc6-20261214`（`sha256:28cfe4829ba68bb7bdace002ec7f579e185fd198a4d6e62ef767c6f30a5ad973`），修正 `verify-family-wechat-integration.mjs` 断言至 `1,14,15,16,17,18,19`（保留基线 `1` 断言），同一镜像实跑 11/11 全绿（`docs/evidence/2026-12-14/integration/bdfa9a36/RESULT.json`）；`test-image-identity.sh` 8/8 通过。
3. **I01 恢复续验入口闭环**：`scripts/restore-probe.mjs` 补全 `--context` 支持与绑定验证，`scripts/recover-new.sh` 新增 `--resume` 续验模式与 `MI_FT_OLD_TOKEN_FILE` 支持并修正 v2 五字段口径提示；实测 7 步演练通过（`i01-recover-resume-drill.txt`，RTO 43.9s，单次轮换）。
4. **E01 `375×812` 双尺寸闭环**：在独立栈 `mi-shots-375b` 补拍 `375×812` 并修复 5 项界面细节，v2 复审 43/43 全通过（`docs/orca/GEMINI-UI-REVIEW.md`）。
5. **B03 / 服务器选型与交付包 r3**：输出 `docs/SERVER-EVALUATION.md`（否决 GCE 生产部署，推荐家庭 VMware 或国内 2C4G 轻量云），核实 WorkBuddy `2026-12-01` 暂停窗口与权限集 id=18 约束，重建交付包 `D:/Code/mi-releases/rc6-final-20261214-r3.tgz`（`RELEASE=bbdf1b9816b8-rc6-0a8328b53d9a`），收敛 `docs/MANUAL-HANDOFF.md` 为 4 项外部关卡。

## 2026-12-12 接管记录

2026-12-12。主指令第 5–21 节适用。正式目录 D:/Code/Project/mi-toolbox，feat/backend-migration，b479e09，包 3.0.0，界面 V3.1。以下均为工作区改动，尚未提交或推送。开发交付与家庭试用均未放行。唯一人工入口见 MANUAL-HANDOFF.md。

|ID / 阶段|优先级|来源与依赖|范围、验收条件|状态|证据或下一步|
|---|---|---|---|---|---|
|A01 接管|P0|§5|可还原接管前代码及未提交内容|VERIFIED|codex/recovery-20261212 指向 b479e09。D:/Code/Project/mi-recovery-20261212 下原始 86 文件 SHA256 对比通过，tracked.patch 仅覆盖其中 4 个已跟踪文件。在独立目录检出恢复分支后按相对路径取回原文件，不覆盖当前工作区。主指令从桌面同名文件补齐，两份 SHA256 一致|
|A02 清点|P1|§5、A01|源文件、工作树、历史结论与入口矩阵|IN_PROGRESS|对照 12 月 5 日 release-p0、12 月 10 日 csv-migration 及当前项目|
|B01 独立运行|P0|§6、A01|Compose、init.ts、index.ts 与客户端联通|IN_PROGRESS|隔离 45613 /health 间接检查内部 PostgREST /ready，rc3。45614 为异卷恢复，候选升级回归中|
|B02 迁移|P0|§6.2、B01|scripts/migrate-workbuddy-csv.mjs，12 表、文件、身份、幂等和事务恢复|IN_PROGRESS|37/37 自测，verify-csv-restore.mjs 在 mi_restore_442e07d0d0 验证 12 表重放、异常回滚及漂移拒绝。待附件核对|
|B03 旧云|P0|§6.1、B02|生产快照、工单原件和身份对照|BLOCKED|WorkBuddy 项目卡片显示暂停，查看用量要求登录。工单 202612109659 仅见 12 月 10 日转述。需恢复只读出口及真实快照|
|C01 登录|P0|§7、B01|微信交换、SQL 14、失效、重入、缓存隔离|IN_PROGRESS|前端替身 47/47。upgrade/f3747e23 在本地替身上游和真实 PostgreSQL 验证身份绑定、拒绝、重入。真微信另列 X01|
|C02 域名|P0|§7、H01|HTTPS、本地代理、体验版独立构建、域名预检|TODO|复核平台与实际配置|
|D01 家庭与库存|P1|§8、B01|共享、权限、数量并发、回收站、导出、记录、位置|IN_PROGRESS|backend3.txt、upgrade/f3747e23 含并发写与邀请、移除、再加入及退出。续验前端|
|D02 健康|P1|§8、B01|计划与打卡、历史、漏服、报告、过敏三分类与提醒|IN_PROGRESS|backend1.txt 有实际定时漏服。verify-family-boundaries.mjs 在 45613 验证过敏三类、跨家庭隔离|
|D03 文件|P1|§8、G01|图片上传、读取、文件恢复与扫码识别降级|IN_PROGRESS|SQL 15、photos.ts、375-light-rc3/item.png 完成上传回读及恢复，复验透明底修复|
|E01 视觉|P2|§9、J01|全路由、大小屏、深浅色、大字、动效与素材|IN_PROGRESS|docs/evidence/2026-12-12 下 390-light、375-dark-large、375-light-rc3 各 13 路由。继续交互|
|F01 工具|P2|§10|环境、技能及 CLI 可用性|IN_PROGRESS|orca-cli 已启用只读搜索，Computer Use 已定位开发者工具，项目有 miniprogram-automator|
|G01 安全|P0|§11、B01|RLS、JWT、角色、白名单、敏感数据、上传、频控与依赖|IN_PROGRESS|检查合法和拒绝路径，保留 utils/data-access.js|
|H01 部署|P0|§12、G01|干净建库、升级、重启、回退、交付包|IN_PROGRESS|已纳入 compose.family-test.yaml 与 scripts/*.sh，家庭初始化不预置测试家庭|
|I01 恢复|P0|§13、H01|加密备份、独立恢复、权限、接口与文件核对|IN_PROGRESS|recovery1.txt 异卷逐表及照片摘要、重启通过。upgrade/f3747e23 明文及加密隔离恢复通过。复验运维脚本|
|J01 回归|P1|§14、B01|静态、业务、接口、自动化与异常恢复|IN_PROGRESS|npm test 退出 0，日志在恢复目录 baseline.txt。继续实测|
|K01 运维|P1|§15、H01|健康、负载、持久化、日志、任务和备份监测|IN_PROGRESS|short.ndjson 本机约 123 秒 9 样本 46 请求无失败，未配置定时备份，不能抵扣真实观察|
|L01 复审|P1|§16–21、A–K|变更审查、测试证据、可复现交付与人工清单|TODO|按操作红线保留未提交文件|
|X01 真机|P0|§19、C02|双账号、双手机、关闭调试验收|BLOCKED|仅有历史开发机结论。需要持机人扫码并实操，之后核对脱敏结果|
|X02 目标机|P0|§19、H01、I01、K01|真实部署、宿主机重启、连续 72 小时|BLOCKED|开发机与目标机分离。需目标机维护窗口及部署授权，之后采集实际结果|
