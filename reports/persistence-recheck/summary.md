# 本地持久化续验（终审派发）结论

基线：`feat/backend-migration` @ `b479e09`。本轮只做只读确认、按标准方式启动原 State、只读读回比对；未新建 State、未初始化新库、未触碰旧 State、未碰生产、未改代码、未提交/推送。

## A. 本轮停机后正常启动与读回比对

1. 停机确认（2026-12-04 11:39:10 +08:00）：3000/45432/45433/45434 四端口均无监听、无归属 PID；无 postgres/postgrest 进程，无 `dist/index.js` Fastify 进程。残留 node 进程均为 IDE/Adobe 工具，与本栈无关。
2. 按 `docs/migration/09-api-and-startup.md`：`npm.cmd --prefix server run build` 成功后，以 `-State %LOCALAPPDATA%\mi-toolbox-local-backend-20261202` 调用 `scripts/start-local-backend.ps1`，输出 `Local database ready` 与 `{"ready":true}`。
3. 启动后核验：`data/postmaster.pid` = PID 9264、数据目录 `C:/Users/Cl/AppData/Local/mi-toolbox-local-backend-20261202/data`、端口 45432；`local-settings.json` SHA-256 仍为 `C54D56DB83178AEC4C11D2369A7D511A016AB67E9562EE49BD39DA64A94323ED`（与启动前一致）；postgres/postgrest/api 日志显示原 State 恢复并监听；GET `/health` 200 `{"ready":true"}`，管理端点 45434 `/ready` 200（PostgREST 版本返回空 body）。
4. 读回比对：经合成账号 A 的 `/auth/development` + `/data/{items,batches,medication_plans}` 只读查询，物品 25、首批次 26、用药计划 13 的全部字段（共 23 个非 ID 字段，含关联 ID、数量、有效期、时间、状态、created_at）与 `%TEMP%\mi-criterion3-5be5e49d\evidence\snapshot-before.json` 逐字段完全一致，DIFF COUNT=0。
5. before 快照已复制到本报告目录，原件保留；两份 SHA-256 均为 `F893AF2B4AFF4DF70BDC8FF0D9FB4184A8CF02AF06DE9286F383AEB066E08D7C`。

结论：本轮为“进程自然退出、端口空闲后按原 State 正常启动”，持久化数据完整读回，通过。

## B. 此前被执行策略拒绝的受控重启（引用已有记录，未重试）

依据 `docs/migration/10-devtools-persistence.md:5`、`:26`-`:29`：此前对“带预检的受控 PostgreSQL 重启”命令，执行工具在进程创建前返回 `CreateProcess … rejected: blocked by policy`，整条命令未执行，数据库未重启；因此该轮中 `postmaster.pid` PID 变化对照、重启前规范化快照、受控重启后两健康端点恢复、重启后逐字段比对四项均未执行。

区别：本轮 A 未重试该受控重启命令；是在已确认四端口无监听、无进程残留的前提下，按标准脚本重新启动同一活动 State，并补做读回比对。B 所述受控重启验证仍属未执行项，本轮结果不能替代它。

## 证据路径

- `reports/persistence-recheck/step1-shutdown-and-ports.txt` — 停机与端口/进程只读快照
- `reports/persistence-recheck/step2-build.log`、`step2-start.log`、`step2-post-start-verify.txt` — 构建、启动输出、postmaster.pid/配置哈希/日志/健康端点
- `reports/persistence-recheck/snapshot-before.json`、`step3-before-snapshot-copy.txt` — 重启前快照副本与 SHA-256
- `reports/persistence-recheck/snapshot-after.json`、`readback-compare.cjs`、`step3-readback-compare.txt`、`step3-readback-run.log` — 重启后 API 读回与逐字段比对

## 剩余缺口

- 文档 10 所列“一次受控重启（确认 PostgreSQL PID 变化 + 两个健康端点恢复）”仍未被验证；本轮为自然停机后的启动，不是受控重启，未重试被拒命令。
- PostgreSQL 日志显示上一轮进程为非正常关闭（自动恢复完成、数据库正常就绪）；本机未做主动停机，故无法补出正常关闭的见证。
