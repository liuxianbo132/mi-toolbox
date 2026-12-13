# 持久化验收 B · 授权后结果

**环境阻塞。** 四百五老大授权先恢复现有 synthetic State，再在预检通过时执行一次受控 PostgreSQL 重启。

授权后的只读核查确认四个目标端口均无监听；现有 data、PG_VERSION、postmaster.opts、运行时和已构建 Fastify 文件均存在，现有配置文件 SHA-256 与先前记录一致。计划使用原数据目录和原配置启动相同本地服务，跳过所有初始化。

首次提交恢复既有栈的 PowerShell 命令时，执行器在创建 PowerShell 进程前返回 `CreateProcess … rejected: blocked by policy`。拒绝覆盖整条恢复命令，执行器输出未披露命中的具体规则。恢复命令未执行，之后停止操作，无重试或替代执行路径。

因此未取得本轮在线基线，没有执行 `pg_ctl restart`，也没有重启后的 PID、45432 监听、3000/45434 健康和记录 25/26/13 的逐字段比对。既有 `snapshot-before.json` 保留。未改源码、提交或推送。

证据为同目录 `authorized-createprocess-rejection.txt`、`baseline-blocked.txt` 和 `policy-and-plan.md`。
