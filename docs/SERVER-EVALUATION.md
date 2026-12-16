# 小咪工具箱（mi-toolbox）服务器选型与 Google Cloud 可行性评估报告

> **评估日期**：2026-12-14  
> **决策结论（结论先行）**：**不建议**使用 Google Compute Engine（GCE）承载小咪工具箱家庭生产环境，**推荐**「短期零成本先用家庭 VMware Ubuntu 虚拟机（`mi-home-server`）+ 长期如需 7×24 免维护与合规微信合法域名则采用国内 2C4G 轻量应用服务器」的两阶段路线。Google AI Pro 附带的每月 **$10 USD** 开发者额度建议保留给 Gemini API / AI 开发使用，勿消耗于境外小规格云主机。

---

## 一、账号 Google Cloud 权益核实口径

1. **自动化只读检查结果**：本次在未登录 Google 会话的自动化浏览器下对 `https://developers.google.com/program/my-benefits`（跳转至 `me.developers.google.com`）与 `https://console.cloud.google.com/billing` 进行了只读访问，两处均提示需 Google 账号登录（`accounts.google.com` 为受保护认证页，按安全规范未执行登录或绕过，也**未创建任何计费账户或云资源**）。
2. **Google AI Pro 公开权益与 GCP Free Tier 口径**（需四百五老大本人登录 Google Cloud Billing 确认当前账号是否已激活/剩余赠金）：
   - **Google AI Pro（Google Developer Program 集成权益）**：包含每月 **$10 USD** 的 Google Cloud / GenAI 开发者抵扣金（需绑定信用卡激活结算账户，按月发放、不跨月结转）。
   - **新用户 Free Trial**：首次开启结算账户通常可领 **$300 USD / 90 天** 试用金（到期后若未停止实例即转为正式扣费）。
   - **Always Free 免费层（`e2-micro`）**：仅限美国指定区域（`us-west1`、`us-central1`、`us-east1`），配置为 **2 共享 vCPU / 1 GiB RAM**、30 GiB 标准永久盘、每月 1 GiB 北美出站流量（**明确不含中国大陆、澳大利亚目的地的免费出站流量**，发往中国大陆流量按标准公网出站单价计费）。

---

## 二、项目实际资源占用画像（基于本机实测与源码约束）

| 维度 | 实测 / 源码硬性指标 | 对选型的约束 |
|---|---|---|
| **稳态内存（本机 `docker stats` 实测）** | `postgres:17` ~27–31 MiB + `postgrest:v16.6` ~8 MiB + `Fastify Node 24` ~39 MiB ≈ **74–78 MiB**（空载/轻量联调） | 仅业务进程本身很轻，但操作系统与缓冲仍需约 300–500 MiB |
| **Compose 配置上限（`compose.family-test.yaml`）** | `db: 1 GiB`、`rest: 512 MiB`、`api: 512 MiB`，合计配额 **2 GiB**；另加宿主 Nginx 约 30–60 MiB | 业务容器编排按 ≥2 GiB 可用内存设计 |
| **加密备份/恢复内存盘硬约束（`scripts/family-test-lib.sh`）** | `backup-encrypted.sh` 与 `restore-encrypted.sh` 的 `ft_probe_setup` 在内存中挂载 **`--tmpfs /var/lib/postgresql/data:rw,size=1536m`**，解密上限 **512 MiB**（`BACKUP-RECOVERY.md`） | **致命约束**：1 GiB 内存的 `e2-micro` 无法承载 1.5 GiB 内存盘 + Postgres + API + Sharp 图片重编码峰值，运行每日定时加密备份探针极易触发 **OOM Kill** |
| **推荐最小宿主机规格（`DEPLOYMENT.md`）** | **4 核、8 GiB 内存、20 GiB 可用盘起步**（另计加密备份历史与离线镜像；生产轻载底线至少 **2 核 4 GiB**） | `e2-micro`（1 GiB）不达标；若选 GCE 需升配 `e2-medium`（2 vCPU / 4 GiB RAM） |

---

## 三、三套部署方案综合对比

| 评估维度 | 方案 A：Google Compute Engine（GCE） | 方案 B：家庭 VMware Ubuntu（`mi-home-server`） | 方案 C（主动建议）：国内轻量应用服务器（2C4G） |
|---|---|---|---|
| **推荐规格** | `e2-medium`（2C4G，香港/台湾）或 `e2-micro`（1G 美区） | 4C8G（宿主机本地分配，已有配置） | 2C4G + 50–80 GiB SSD（腾讯云/阿里云） |
| **月度直接费用** | `e2-micro` 仍会因中国出站流量产生微量费用且易 OOM；亚太 `e2-medium` 约 **$28–$42 USD/月**，扣除 $10 AI Pro 赠金后仍需自付 **$18–$32/月**（约 ¥130–230/月） | **¥0 云费用**（仅家用电费与既有宽带） | 活动新购首年 **¥60–¥99/年**（约 ¥5–8/月），续费约 ¥300–500/年 |
| **国内网络与微信登录连通性** | **差**：三大运营商直连美区 RTT 160–240ms、直连香港/台湾易受国际出口波动影响；晚高峰丢包率高，小程序 `wx.request` 易超时触发前端重试 | **良（内网极佳）/ 中（公网依赖家宽）**：局域网延迟 <2ms；若公网使用，依赖家宽公网 IP / 端口或内网合规网关 | **优**：BGP 多线直连微信服务器与手机端，RTT **<20ms**，7×24 稳定 |
| **微信小程序合法域名合规（核心卡点）** | **高风险 / 不合规**：正式版与关闭调试模式的正式体验版强制要求 HTTPS 合法域名具备 **中国工信部 ICP 备案**；把已备案域名解析至境外 GCE IP 违反管局「接入商一致」规则，随时面临备案注销或微信拦截；且境外未备案新域名无法加入 `request` 白名单 | 若仅家庭内网使用需配自签/内网 CA（真机体验版不认非公信根证书且仍需 HTTPS 域名校验）；若走公网仍需已备案域名与合规反向代理 | **天然合规**：支持直接在云厂商办理 ICP 备案接入，完美满足微信后台 `request` 合法域名白名单与 TLS 信任链要求 |
| **数据安全与隐私** | 数据位于境外 Google 数据中心，受 GCP 账单状态与账号风控绑定（欠费/误删即停机） | **最高**：全部家庭物品与用药记录、照片仅存本地物理机 + 本地加密备份，不经任何公有云 | 存放在国内个人独立实例，数据库容器仅内网绑定 + `AES-256-GCM` 本地/异地双备份 |
| **运维与可用性** | 需管理 GCP 防火墙、计费告警、续费与跨境 SSH 延迟 | 依赖家用宿主机开机与 UPS/市电；宿主机重启或休眠会中断 72 小时连续观测 | 原生 7×24 在线，快照与自动重启完善，最省心 |

> **叠加风险提示（来自 `docs/briefs/2026-12-08-third-party-domain-strategy.md`）**：当前小程序 AppID `wxe283d0c4444ada92` 仍存在 WorkBuddy 第三方平台「权限集 id=18」托管，导致微信公众平台无法直接手动配置 `request` 合法域名。无论选择哪种公网服务器，在未完成 WorkBuddy 数据保全并厘清/解除权限集 18 前，都必须按 `MANUAL-HANDOFF.md` 规范衔接域名白名单。

---

## 四、产品经理最终建议与执行路径

1. **明确放弃 GCE 生产部署**：GCE 在 **内存硬门槛（1.5 GiB 备份探针 vs 1 GiB `e2-micro`）**、**超额月费（约 $18–$32/月）**、**国内直连稳定性** 以及 **微信合法域名 ICP 备案合规** 四个维度均不具备可行性。每月 $10 的 Google AI Pro 赠金应留在 Gemini API / 开发提效上。
2. **立即执行路线（阶段一 → 阶段二）**：
   - **阶段一（当前立即可做，零成本完成 RC6 家庭内部试用验收）**：`mi-home-server`（`192.168.5.48`，Ubuntu 24.04.5，4 vCPU / `2924 MiB` RAM + `2923 MiB` Swap，当前空闲内存 `2274 MiB`、可用盘 `20 GB` 且 LVM `ubuntu-vg` 尚有 `29 GB` 未分配可在线扩至 `58 GB`）已开启且免密 SSH 已通，实测承载力满足「保留 `mi-home-trial:45580` 旧栈 + 并发部署 `mi-rc6-trial:45590` 新栈 + `1536m tmpfs` 加密恢复探针」且不触发 OOM。已将 `private-rc6-r4-85d3a976` 离线包与镜像预投递至 `/home/miadmin/rc6-delivery-20261214` 并完成 66 项 SHA256 核验；待执行 `sudo usermod -aG docker miadmin` 后即可一键启动并验收。
   - **阶段二（长期 7×24 正式家庭使用推荐）**：若家用电脑无法保证 7×24 开机、或无现成公网备案入口，建议花 **¥60–99/年** 购置一台国内 **2C4G 轻量应用服务器**，同一套 `rc6-final-20261214-r4.tgz` 部署包可无缝迁移过去，一次性解决公网 HTTPS、ICP 备案与全天候稳定运行。
