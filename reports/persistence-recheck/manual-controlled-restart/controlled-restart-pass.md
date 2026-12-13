# 受控 PostgreSQL 重启验收通过

2026-12-04 12:21（北京时间），用户在本机对既有 synthetic State 执行一次 pg_ctl restart。此前的前置检查阻塞记录保留在 result.md。

| 核验项 | 结果 |
| --- | --- |
| PostgreSQL PID | 13588 → 25912。重启前后监听 PID 分别匹配同一 data 目录的 postmaster.pid |
| 45432 | 127.0.0.1 恢复监听，PID 25912 |
| 3000/health | HTTP 200，ready=true |
| 45434/ready | HTTP 200 |
| 数据读回 | 物品 25、首批次 26、用药计划 13。3 个主键和 24 个非主键字段一致，DIFF COUNT=0 |
| 两份 JSON 的 SHA-256 | F893AF2B4AFF4DF70BDC8FF0D9FB4184A8CF02AF06DE9286F383AEB066E08D7C |

PostgreSQL 日志显示 PID 13588 收到 fast shutdown，完成关闭与检查点，随后 PID 25912 监听端口并接收连接。重启命令输出记录了停止和启动完成。归档时该日志仍被 PowerShell 占用，未取得其文件哈希或 pg_ctl 退出码行。两份快照哈希及比对脚本退出码 0 均已取得。

证据包括 before-live-20261204.log、restart-output.log、after-live-20261204.log、snapshot-before.json、snapshot-after.json、step3-readback-compare.txt 和 readback-output.log。该次受控重启持久化验收已闭环。
