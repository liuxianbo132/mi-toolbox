# RC6 安全复核

2026-12-12。范围为本地代码、Git 可达历史文本、隔离服务和依赖锁文件。未对外部服务进行攻击测试。health 通过只表示依赖就绪。

|风险|处理及验证|
|---|---|
|旧云误连、调试登录、账号混用|默认阻断未配置环境，候选构建启用 URL 校验。production 拒绝 staging，开发登录 404。APP ID、origin、身份变更、过期、续期和晚到 401 受测。|
|JWT、退出与密钥|限定 HS256、有效期、aud、角色，数据库保存单设备撤销摘要。重启后旧凭证仍被拒绝，其他设备有效。无网络退出只能本地清除，旧令牌最长到签发后 12 小时。|
|横向访问、角色、字段|PostgREST 仅内网，禁止数据表通配转发。SQL 09、10、14–17 及业务 RPC 做成员、归属、角色、字段和删除边界。记录只能追加，本人 actor 必须匹配。展示昵称可自行填写，不得用于身份验证。照片、计划和档案跨家庭不可见。|
|文件、输入、日志|照片限制体积、像素、格式和并发并重编码。迁移拒绝路径越界、危险 JSON 键和异常结构。参数化身份查询，迁移使用固定列与转义。原生 WXML 文本展示，无动态 HTML 执行入口。禁记微信上游完整 URL、授权值、查询正文。|
|基础设施|数据库无宿主映射，API 环回，非 root、只读根、限制进程、内存与日志。Nginx TLS、本机模拟证书、非法主机名和路径拒绝已验。Docker 管理员仍能读取进程配置，限制宿主权限并加密磁盘。|
|第三方依赖|根目录首次 npm audit 报 11 项，集中在自动化开发依赖，含 3 critical、1 high。固定 miniprogram-automator 0.13.0 并覆盖 debug、jpeg-js、mkdirp、phin 等依赖。新目录 npm ci --ignore-scripts 安装 79 包，自动化可运行。官方 registry 对根和 server 锁文件最终均为 0。开发工具仍含过时依赖，保持仅本机使用，不进入交付小程序。|
|凭据|scripts/audit-workspace.mjs 按规则检查历史对象和项目文本，scripts/audit-secrets.js 对照隔离随机配置扫描证据。没有命中已检查模式。旧云发布标识保留在兼容源代码，独立构建排除。规则扫描无法证明所有历史二进制或外部日志绝无凭据。|

权限证据见 permissions.json、integration.json、bound5.txt、resilience2.txt、verify.txt。自动化登录使用测试上游。真实账号、真实证书、微信后台权限和宿主防火墙尚不可验。发现泄漏时先隔离相应入口，通知管理员批准撤销、轮换和重新绑定，严禁把原值放进工单。

## G01 复审整改（2026-12-13）

| 编号 | 问题 | 处理 | 证据 |
|---|---|---|---|
| P0-1 | 移除成员不轮换邀请码，被移除者可用旧码重新加入；加入与移除缺少串行化 | 新增 `sql/18-invite-rotation.sql`：内部函数 `rotate_invite_code` 只对 RPC 开放；`join_household` 对家庭行加共享锁；`remove_member` 在同一事务内完成归档与轮换；`leave_household` 语义不变（不轮换） | `docs/evidence/2026-12-13/g01-p0-1-drill.txt` 12/12 PASS；并发锁等待实测约 4.25 s（`g01-p0-1-concurrency.txt`） |
| P0-2 | CSV 迁移对 members 缺 role/left_at、非法角色、户主缺失/重复/不符不拒绝 | `scripts/migrate-workbuddy-csv.mjs`：members 强制要求 owner_id/role/left_at 列；校验角色枚举、在册户主唯一、与 households.owner_id 一致、户主不得离开、单账号仅一个在册身份；历史离开成员保留 | `node scripts/migrate-workbuddy-csv.mjs --selftest` → `CSV_SELFTEST=OK cases=47` |
| P1 | 旧快照恢复后未复核撤权、旧邀请与会话失效 | 新增 `sql/drills/2026-12-13-restore-hardening.sql` 并接入 `scripts/recover-new.sh`（先 init 补迁移，再加固，FAIL 拒绝切流） | `g01-p1-hardening.txt`（3 家庭 / 4 成员，三项断言通过）；缺依赖时在恢复副本上正确中止 |

被移除成员的文件访问同样受控：`mi_local.item_photos` 的策略基于 `public.items` 的成员可见性，移除后 `read_item_photo` 返回空，演练已覆盖（`PASS removed-no-photo`）。

会话边界：恢复旧快照会丢失快照之后的撤销记录，脚本不重建，切流时由所有者批准轮换 JWT 密钥补齐，未获批准不改密钥。
