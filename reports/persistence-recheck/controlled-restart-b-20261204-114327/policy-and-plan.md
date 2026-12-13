# 持久化验收 B 可行性与执行器边界

2026-12-03 的验收记录 docs/migration/10-devtools-persistence.md 记载，执行器在创建 PowerShell 进程前拒绝了包含预检与受控重启的整条命令，返回 CreateProcess … rejected: blocked by policy。已有记录未提供命中的规则或可独立归因的子命令。docs/migration/05-tests.md 另记载 2026-12-02 同类拒绝以及针对其他合成记录的历史成功重启。

本次执行器允许只读 PowerShell、pg_ctl status、监听核对和健康检查。审批策略为 never，无法请求升级执行权限。restart 本轮未提交，具体是否仍命中策略只能在目标栈在线且用户明确授权后，以一次执行请求验证。若收到策略拒绝，保存错误原文及时间并结束该次尝试。

第一轮只读核查见活动 synthetic State 数据目录 C:\Users\Cl\AppData\Local\mi-toolbox-local-backend-20261202\data，pg_ctl status 退出 0，postmaster.pid 与 127.0.0.1:45432 均指向 PID 9264，PostgREST PID 5748，Fastify PID 27368，分别访问 45434/ready 与 3000/health 均返回 HTTP 200。仓库及临时原件中的 snapshot-before.json SHA-256 均为 F893AF2B4AFF4DF70BDC8FF0D9FB4184A8CF02AF06DE9286F383AEB066E08D7C。

11:43:27 +08:00 保存即时预检时，四个监听均消失。11:43:36 +08:00 复查 pg_ctl status 退出 3 并返回 no server running，两个健康检查 HTTP 000；旧 PID 9264 已被 PowerShell 复用。当前只能确认服务消失，无法归因。复查原始输出见 baseline-blocked.txt。把停机后的启动计作受控重启会漏掉运行中停机证据。

执行计划要求运行中的同一 synthetic State、45432 listener 与 postmaster.pid/PID 一致、3000/45434 健康、物品 25/批次 26/计划 13 与现有快照逐字段一致，再由用户明确确认后执行一次 pg_ctl restart -m fast -w -t 30。成功后要求 PostgreSQL PID 改变并重新持有 127.0.0.1:45432、两个健康端点恢复和三个对象逐字段一致。探针仅签发本地合成登录 token 并读业务表。证据输出使用本轮目录，原证据保留。现有 start-local-backend.ps1 会重放初始化，因此当前任务未调用该脚本。
