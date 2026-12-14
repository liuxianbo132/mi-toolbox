# 小咪工具箱 · 测试报告（本机实测）

更新：2026-12-13。执行人：二傻子。基线：`feat/backend-migration` @ `b479e099`，工作区 27 个已跟踪改动 + 69 个未跟踪，零暂存，未提交未推送。

本报告只收录**实际执行并留有输出**的结果；未执行或环境不具备的项目写在各节末尾，不并入通过数。

## 1. 静态与单元回归

命令：`npm test`（10 个校验脚本串联）、`npm run verify`（再加 server 构建、路由矩阵、续期、CSV 自测、加密往返）。

- 修后独立日志：`docs/evidence/2026-12-13/regression-after-ui-fix.txt`（2026-12-13 22:26，`npm_test_exit=0`、`verify_exit=0`）
- 首轮基线日志：`docs/evidence/2026-12-13/regression.txt`

| 断言组 | 结果 |
| --- | --- |
| 静态结构 + 13 路由 + 组件 + 事件绑定 | 153/153 |
| 物品资产、别名、兜底与 PNG 载荷 | 通过（17 类） |
| 会话去重、瞬时刷新、重试、换号、登出 | 通过 |
| 更新下载失败与会话延续 | 通过 |
| 库存与用药业务断言 | 通过（6/6 + 库存组） |
| 三态主题解析、持久化、系统事件 | 通过 |
| 底部导航材质与 13 组对比度 | 通过（最差 4.73:1 浅色 / 5.30:1 深色） |
| P3 五项、P4 动效 | 通过 |
| 路由矩阵 | 48/48 |
| CSV 迁移工具自测 | 37/37 |
| 加密往返（含 3 MB 字节级一致、错摘要不产出） | 6/6 |
| server TypeScript 构建 | 通过 |

## 2. 模拟器 UI 实测（微信开发者工具）

环境：DevTools 自动化端口 9424；隔离后端 `127.0.0.1:45630`（`mi-shots-api`，仅该容器开 dev login）；隔离库 household 1 合成数据。

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 375×812 浅色全 13 路由 | 13/13 ok，无 issues、无 console error | `docs/evidence/2026-12-13/rc6c-375-light/result.json` |
| 375×812 深色 + 大字全 13 路由 | 13/13 ok | `docs/evidence/2026-12-13/rc6c-375-dark-large/result.json` |
| 滚动底部 4 页（item / plan-form / profile / item-form） | 4/4 成功 | `states-375-light/`、`states-375-dark-large/` |
| 关键状态：筛选抽屉、回收站非空、错误态、未登录 | 4/4 成功 | 同上 |
| 390×844 宽屏 | **未执行**（DevTools 设备档无法通过 CLI/automator 切换，见 `shots-index.md` 第四节） | — |

## 3. 隔离后端与数据

- `GET /health` → `{"ready":true}`；`POST /auth/development` → `mi-local-a`。
- 数据链路 `GET /data/households`、`GET /data/items` 在补齐内部网络后正常返回。
- 种子数据：8 物品 / 9 批次 / 1 用药计划 / 13 打卡记录（`docs/evidence/2026-12-13/seed-shots.sql`，合成数据）。
- 未改动原 `mi-family-trial` api 容器与数据卷；临时容器 `mi-shots-api` 仅绑定 127.0.0.1:45630。

## 4. 未执行或环境不具备

| 项 | 原因 |
| --- | --- |
| 390px 全路由 | 见上；需在可见窗口切换设备档 |
| 真实微信登录、双账号双手机 | 需真实手机与账号（`docs/MANUAL-HANDOFF.md`） |
| 目标服务器部署、宿主机重启、72 小时观测 | 需目标机维护窗口与实际时间 |
| Recorded WorkBuddy 生产数据迁移 | 云服务暂停，真实 CSV 与身份映射不可得 |

## 5. 复跑

```bash
cd D:/Code/Project/mi-toolbox
npm test
npm run verify
```

模拟器两套截图与状态补图的完整命令见 `docs/evidence/2026-12-13/shots-index.md` 第五节。

## 6. G01 复审整改（2026-12-13 追加）

| 项 | 命令 / 环境 | 结果 | 证据 |
| --- | --- | --- | --- |
| 迁移工具自测（含成员/户主新规则） | `node scripts/migrate-workbuddy-csv.mjs --selftest` | `CSV_SELFTEST=OK cases=47`（新增 10 例：合法成员、历史离开成员、缺户主、重复户主、户主不符、非法角色、多份在册身份、户主离开、缺 role 列、缺 left_at 列） | `docs/evidence/2026-12-13/g01-regression.txt` |
| 移除成员行为演练（隔离库，事务回滚） | `sql/18-invite-rotation.sql` + `g01-p0-1-drill.sql` | 12/12 PASS：移除成功、邀请码轮换、旧码 not_found、新码可加入、被移除者看不到家庭/物品/照片、主动退出语义不变且不轮换 | `docs/evidence/2026-12-13/g01-p0-1-drill.txt` |
| 并发串行化 | 两会话持锁实测 | 轮换 UPDATE 被共享锁阻塞约 4.25 s，与持锁时长一致 | `docs/evidence/2026-12-13/g01-p0-1-concurrency.txt` |
| 切流前加固脚本 | `sql/drills/2026-12-13-restore-hardening.sql` | 隔离库：`PASS invite-unique` / `PASS owners-consistent` / `PASS single-active-membership`，3 家庭 4 成员；缺依赖的恢复副本上按预期中止（不假通过） | `docs/evidence/2026-12-13/g01-p1-hardening.txt` |
| 静态与单元回归 | `npm test` / `npm run verify` | 退出码 0；路由矩阵 48/48、加密 6/6、CSV 47 例 | `docs/evidence/2026-12-13/g01-regression.txt` |

双栈集成回归（`scripts/verify-family-wechat-integration.mjs`，候选镜像 `mi-codex:g01-candidate`，网段 10.253.9）：11 项检查全部通过，含全新启动拒绝开发登录、缺密钥/非法参数失败关闭、升级与迁移重放、离线身份审批与幂等导入、跨家庭拒绝、升级前后备份恢复、加密恢复、**邀请码轮换后的移除/再邀请/退出语义**、登出后调 API 重启仍有效。证据目录 `docs/evidence/2026-12-13/integration/01c9b766`（`RESULT.json` 记录 11 项检查与端口、镜像摘要）。

## 7. 双限额接管阶段容器端到端补验与终验回归（2026-12-13/14，内务长卿执行）

为彻底闭环 P0-1（初始化事务原子回滚）、P0-2（运行级会话证明与切流加固）及 B02（正式 CSV/附件迁移脚本），使用当前仓库源码构建隔离镜像 `mi-codex:rc6-verify` 并拉起一次性独立栈 `mi-codex-rc6v`（端口 `127.0.0.1:45660`，测试完成后仅清理本轮临时资源，未触碰既有容器与卷）：

| 项 | 命令 / 环境 | 结果 | 证据 |
| --- | --- | --- | --- |
| P0-1 初始化失败原子回滚实库演练 | `mi-codex-failv`（基线 17 → 18 正常 + 19 注入 `SELECT 1/0;` → 真实 SQL 重跑） | **PASS**：19 失败触发外层回滚，18 与 19 均未提交（`initialized={1,14,15,16,17}`、`rotate_invite_code=NULL`、`restore_attestation=NULL`）；换真实 SQL 重跑后升级至 `{1,14,15,16,17,18,19}` | `docs/evidence/2026-12-13/rc6-container-drills.txt` |
| P0-2 运行级证明 + `restore-probe.mjs` + 加固脚本端到端 | `mi-codex-rc6v`（`127.0.0.1:45660`） | **PASS**：缺记录拒绝、历史 `run_id` 拒绝、有效令牌 `restore-probe` 退出码 3 且零写入（同步修复 Windows Node 24 `fetch` 未消费导致的 libuv 崩溃及 `--project`/`--method` 白名单校验）、失效令牌 401 写入本轮证明后加固脚本 13/13 `PASS`、0 `FAIL` | `docs/evidence/2026-12-13/rc6-container-drills.txt` |
| B02 正式 CSV 与附件回归脚本 | `node scripts/verify-csv-restore.mjs mi-codex-rc6v`（补齐缺失的 `createRequire` 导入） | **PASS**：导入守卫与序列回滚、12 表双次导入摘要一致与 RLS、户主错误与合法改名漂移拒绝、`sharp` PNG→JPEG 两次回读字节一致（314 B 96×72）、错绑与冲突字节拒绝、离队历史成员计划保留全通过 | `docs/evidence/2026-12-13/b02-verify-csv-restore.txt` |
| 终版静态与单元全量回归 | `npm run verify` + `test-init-transaction.mjs` (6/6) + `test-reconciliation-model.mjs` (12/12) | **PASS**：153/153 静态与素材、前端接线 48/48、CSV 47 例、加密 6/6、`server` 构建全绿 | `docs/evidence/2026-12-13/final-verify.txt` |
| 凭据与工作区泄露审计 | `node scripts/audit-workspace.mjs` | **CLEAN**：扫描 13 个根/工作树、1268 个 Git 历史对象、4692 个文件，`findings=[]` | — |
| 独立库 390×844 视觉与状态实拍 | `mi-shots-iso` (`rc6d-390-*`、`states-rc6d-390-*`、`states-rc6d-390-item4`) | **PASS**：13/13 路由 + 有效 `plan-form` 滚底 + `trash` 非空 + `inventory-filters` 抽屉 + 在库 `item4` 底部安全区全通过；旧 `rc6c-375-*` 已作废仅留审计 | `docs/orca/GEMINI-UI-REVIEW.md` |
| 终版服务器交付包 | `node scripts/package-server.mjs D:/Code/mi-releases/rc6-final-20261214`（兼容 Windows bsdtar 与 GNU tar） | **PASS**：`version=b479e099dfba-rc6-ac2bad201be2`，66 文件，`tgz` 含 `sql/19`、加固脚本与 `restore-probe.mjs`，`sha256=2a07d838e701609c622f2c757ecf6ed2b66cf533afeb1688e2f4206b4d00f43e` | `D:/Code/mi-releases/rc6-final-20261214.sha256` |

## 8. 2026-12-14 全权接管工程收尾与双尺寸实测

使用当前工作区构建统一终版候选镜像 `mi-codex:rc6-20261214`（不可变 ID `sha256:28cfe4829ba68bb7bdace002ec7f579e185fd198a4d6e62ef767c6f30a5ad973`）完成全部本地阻塞项闭环：

| 项 | 命令 / 环境 | 结果 | 证据 |
| --- | --- | --- | --- |
| 统一镜像双栈全链路集成（含 SQL 19） | `MI_TEST_CANDIDATE_IMAGE=mi-codex:rc6-20261214 MI_TEST_SUBNET_PREFIX=10.253.40 node scripts/verify-family-wechat-integration.mjs docs/evidence/2026-12-14/integration` | **PASS**：11/11 全绿，全新建库与基线 `b479e09` 升级均达到 `{1,14,15,16,17,18,19}`，跨家庭读写拒、加密恢复 16 计数、成员移除轮换与重启后登出保持全部通过 | `docs/evidence/2026-12-14/integration/bdfa9a36/RESULT.json` |
| `recover-new` + `restore-probe` + `--resume` 端到端演练 | 隔离状态目录 + `mi-codex:rc6-20261214`（7 步闭环） | **PASS**：缺证明拒绝（exit 3 + 两步续验提示）→ 有效旧令牌被 `restore-probe` 拒绝（exit 3，0 写入）→ 失效令牌 401 写入证明后 `--resume` 13/13 `PASS`（RTO 43.9s，单次轮换），物品与衍生照片 SHA-256 字节回读一致 | `docs/evidence/2026-12-14/i01-recover-resume-drill.txt` |
| 历史联调库只读边界核查 | `mi-family-trial-db-1`（只读查询，零写入） | **DONE**：核实 `initialized={1,14}` 与 SQL 15/18 对象漂移、4 合成成员、2 条 `devtools-*` 身份绑定、3 个轮换邀请码，永久冻结为只读审计卷 | `docs/evidence/2026-12-14/mi-family-trial-boundary-verification.txt` |
| 镜像身份回滚自测 | `bash scripts/test-image-identity.sh` | **PASS**：8/8 | — |
| 独立库 `375×812` 全量实拍与 5 项 UI 修复复审 | `mi-shots-375b`（`127.0.0.1:45641`，DevTools 无 BOM 切至 `iPhone 12/13 mini` 375×812） | **PASS**：修前发现 5 项细节（`~ null`、`禁用` 高度拉伸、`开封后有效期` 折行、空态顶部留白、图表拥挤）；修后 `rc6d-375b-v2-*` 与 `states-rc6d-375b-v2-*` 43/43 全通过 | `docs/orca/GEMINI-UI-REVIEW.md` |
| 终版交付包 r3 重建与校验 | `node scripts/package-server.mjs D:/Code/mi-releases/rc6-final-20261214-r3` | **PASS**：`RELEASE=bbdf1b9816b8-rc6-0a8328b53d9a`，66 文件，`sha256=064c34d385f67607736ded0df26802aa0481b224b5a4c3ef9fb888323787a135` | `D:/Code/mi-releases/rc6-final-20261214-r3.sha256` |
