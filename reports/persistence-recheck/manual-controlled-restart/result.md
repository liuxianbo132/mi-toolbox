# 2026-12-04 受控 PostgreSQL 重启验收

结果为前置检查阻塞。指定 synthetic State 的 postmaster.pid 残留 9264，该 PID 无对应进程，也无活动数据库前置基线。本轮未执行 pg_ctl restart。

| 核验项 | 结果 |
| --- | --- |
| 实际 Git 基线 | feat/backend-migration @ b479e09 |
| PostgreSQL PID | 重启前无活动 PID。PID 文件残留 9264。重启后无 PID 证据 |
| 45432 | 预检无监听，未产生重启后结果 |
| 3000/health | 预检 HTTP 000，curl 连接失败或超时 |
| 45434/ready | 预检 HTTP 000，curl 连接失败或超时 |
| 原快照 SHA-256 | F893AF2B4AFF4DF70BDC8FF0D9FB4184A8CF02AF06DE9286F383AEB066E08D7C |
| 数据 DIFF | 未测。已确认原快照含物品 25、批次 26、用药计划 13。未取得重启后快照 |

完整预检命令输出见 preflight.log。此前拒绝恢复命令的原始执行器错误保留在同级报告目录下的 controlled-restart-b-20261204-114327/authorized-createprocess-rejection.txt。本轮未提交该命令。

剩余验收需要让同一既有 State 先恢复运行并建立在线基线，然后执行一次 pg_ctl restart 并证明 PID 变化、健康恢复和逐字段读回。
