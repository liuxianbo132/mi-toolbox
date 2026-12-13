# C-01 只读证据

初次采样时间 2026-12-04 15:22–15:23 北京时间，Windows 本机，仓库 `D:/Code/Project/mi-toolbox`。

## 仓库与现场服务

| 检查 | 原始结果或最小摘录 |
|---|---|
| `git status --short --branch` | `## feat/backend-migration`，已有未跟踪项 `docs/migration/10-devtools-persistence.md` 与 `reports/`。 |
| `git rev-parse HEAD` | `b479e099dfbae7a5eb1a0391e42cfd9c951b7dbb`。 |
| `git diff --stat`、`git diff --cached --stat` | 均无输出。 |
| `git worktree list` | 当前 `feat/backend-migration` 在 `b479e09`。另有 UI 分支和 QA 分支各在 `cc5b783`。 |
| `docker ps` | 退出 0，输出为空。 |
| `docker compose ls -a` | 退出 0，阶段 A/B 与 QA 项目均为 `exited`。直接运行默认 `docker compose ps -a` 返回插值错误，例如 `required variable MI_JWT_SECRET is missing a value: required`。容器状态由无需注入参数的 `docker ps -a` 与 `docker compose ls -a` 复核。 |
| Windows TCP 监听 | `127.0.0.1:3000` Node PID 3424，`127.0.0.1:45433` 和 `:45434` PostgREST PID 11768。本次查询无 `443`、`45432` 或阶段 B 的 `54443` 监听。 |
| `curl.exe -sS --max-time 5 -w ' HTTP=%{http_code}\n' http://127.0.0.1:3000/health` | `{"ready":false} HTTP=503`。curl 退出 0 表示完成 HTTP 传输。 |
| 同参数访问 `http://127.0.0.1:45434/ready` | 空响应体、`HTTP=503`。 |
| `project.config.json` AppID 与源码 LOCAL 常量比较 | AppID 存在，匹配结果为 `False`。 |

15:26:03 两个端点复查均为 HTTP 503。45432 无监听，阶段 A 曾记录相同端口现象和数据库恢复证据。本次根因及 Windows 进程退出来源未复核。

在 Node 内以模拟 `wx` 验证了五个分流断言，包括缺失账号、主项目 AppID 体验版、LOCAL 开发工具、LOCAL iOS 体验版、LOCAL iOS 开发版。断言全部通过，仅调用 `backendEnvironment`，没有初始化适配器或访问网络。交付检查确认模板 JSON 可解析、文档相对路径可解析，且 HEAD、暂存区和已跟踪文件无变动。

## 测试主机与公网入口

对照本次任务正文、桌面《小咪工具箱-V3.1家人真机测试与双Bot协作方案》、阶段 B B-01/B-06、`docs/migration` 和迁移交接。材料描述现有测试主机和自有子域名的选型，阶段 B 明记外部资源待确认。未找到所有者指定的主机标识、测试 FQDN、预期入口地址和远程只读核查入口。源码里的 WorkBuddy 域名只作为正式路由证据。

| 检查项 | 本次状态与精确原因 | 拿到目标后的取证 |
|---|---|---|
| 主机归属与服务 | 未执行。缺少测试主机标识和已授权只读入口。 | 由所有者给出归属、环境和是否与其他服务共用，提供脱敏容器及监听清单。公网 DNS 指向 CDN 时另核实源站归属。 |
| A / AAAA / CNAME | 未执行。缺少测试 FQDN。 | 系统解析器和批准的独立递归解析器分别查询，记录 RR、TTL、解析器、时间及具体错误。没有 AAAA 可接受。若存在 AAAA 则 IPv6 路径也进入验收，直连 A 记录无需 CNAME。 |
| TCP 443 | 未执行。缺少测试 FQDN 或确认的入口 IP。 | 对获准目标记录来源网络、地址族、握手结果。按解析地址分别检查并绑正确 SNI。 |
| TLS 信任链、SAN、到期 | 未执行。缺少用于 443 与 SNI 的 FQDN。 | 保存系统信任校验结果和服务端返回的证书链信息，核对 SAN 与 SNI、证书生效和到期时间、TLS 协议及中间证书。 |

以上公网项止于输入缺失，没有网络错误、远端拒绝或证书错误可记录。需补充测试 FQDN、主机标识、预期入口地址或 CDN 映射，以及获准的只读主机检查方式。

目标确认后，可在工作站将 `$stagingHost` 设为批准的测试子域名后使用以下只读探针。记录当前本地信任库、出口网络和实际错误。Windows curl 与 OpenSSL 可能使用不同信任库，OpenSSL 使用已经验证来源的公开 CA bundle。TLS 1.2 与 1.3 可按各自参数复查，每个 DNS 地址可用 `curl --resolve` 保持正确 SNI。手机证书信任与合法域名仍需单独验证。

```powershell
'A','AAAA','CNAME' | ForEach-Object { Resolve-DnsName -Name $stagingHost -Type $_ -DnsOnly }
Test-NetConnection -ComputerName $stagingHost -Port 443
curl.exe --head --silent --show-error --max-time 10 "https://${stagingHost}/"
'' | openssl s_client -connect "${stagingHost}:443" -servername $stagingHost -verify_hostname $stagingHost -verify_return_error -CAfile $approvedPublicCaBundle -showcerts
# 从上一步证书输出提取公开叶证书 PEM 后，检查 SAN、签发者和有效期。
openssl x509 -in $publicLeafPem -noout -subject -issuer -dates -ext subjectAltName
```
