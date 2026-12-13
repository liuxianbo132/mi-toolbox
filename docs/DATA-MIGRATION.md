# 旧云退出与迁移

**没有取得或导入真实历史数据，禁止将隔离演练当成生产迁移。** 未取得的内容包括家庭、成员、库存与批次、位置、操作历史、过敏原及药品关联、计划和打卡、请求记录、原始文件、身份对照。在用户确认前不允许拿空库替换原业务。

## 来源与时间风险

12 月 12 日电脑端 WorkBuddy 项目卡片显示云服务暂停，查看用量进入登录界面。12 月 10 日桌面材料转述工单 202612109659，Orca 项目搜索未找到原始工单。按转述只可尝试逐表 CSV 和逐文件下载，不保证支持整库、身份导出或单独解开域名托管。[WorkBuddy 云服务说明](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/App-Publishing/Cloud-Services) 提示暂停期间不可访问和导出，按套餐可能有自暂停日起 30 或 60 天的保留期限。具体套餐、暂停时间和删除日期仍需官方核实。12 月 21 日是所见资源刷新提示，不能当成保留期限。

优先由账号管理员在原工单确认暂停起算时间、最晚保全日、只读恢复窗口、导出范围、身份对照替代方式、域名代配与解绑影响。仅提供应用标识、工单号、状态截图和报错时间。未发新工单，未付费、解绑、删云、改密或恢复写入。

## 私有工作区

在加密磁盘按批次建 raw/、files/、derived/。原件只读，记录导出时间、字符集、时区、每表行数、文件大小和 SHA-256。禁止放入仓库、工单或聊天。冻结原写入后同一时间窗导出。逐表导出无法保证一致快照，需复核首尾变动。无真实结构时只声明对仓库内契约兼容。

|来源文件名，均加 .csv|目标与关键核对|
|---|---|
|households、members|同名 public 表，id、owner_id、角色、邀请码、left_at、每人唯一有效家庭|
|items、locations、batches、records|物品、位置、批次、流水，保留 ID、日期、数值、软删除和历史归属|
|allergies、drug_allergy_links|成员、家庭与药品关系，旧 NULL 分类保留为待分类|
|medication_plans、medication_doses|times 数组、频次、带时区时间、成员、状态和历史|
|medication_plan_requests、stock_intake_requests|actor_id + request_id 复合键和 submitted JSON，防止重放重复入库|

具体字段、必填及类型见 scripts/migrate-workbuddy-csv.mjs 的 TABLES。仅 UTF-8，每表一个文件，空表保留表头。兼容带引号空文本、换行和嵌套 JSON。扁平化会丢失一些字符串和数字的类型区别，必须与可信原件抽样核对。自动拒绝缺表、未知字段、重复键、悬空引用与跨家庭引用。缺列警告逐项裁定，不能自行补造真实值。发现差异重做新批次，禁止手改原件。

```bash
umask 077
node scripts/migrate-workbuddy-csv.mjs --selftest
node scripts/migrate-workbuddy-csv.mjs --dir /private/raw --out /private/derived/data.sql
```

生成的 SQL 含原始数据，始终给 --out。只在初始化完毕、无业务流量、无测试种子的新隔离数据库使用。先核实目标容器和命名卷，然后在**同一 psql 会话**操作。下面的 DB 必须是核实过的隔离容器。拒绝未确认范围、已有不同快照。迁移持有写锁，事务内导入及校准序列，双向 EXCEPT ALL 比对导出列。已退出成员用事务内临时唯一标识加载历史关系，提交前恢复原标识，禁止为已退出成员保留生效中计划。不会关闭 RLS 或触发器。

```bash
{ echo "SET mi.import_scope='isolated';"; cat /private/derived/data.sql; } | docker exec -i "$DB" psql -Xq -v ON_ERROR_STOP=1 -U mi_admin -d mi_toolbox
```

## 附件和账号

12 张表没有通用文件字段。原件另存，逐项核准文件引用、物品和家庭。一物一图，不确定、多图或非图片保留私有原件待核对，不丢弃。manifest.json 为数组，每行含 item 和 household 十进制字符串、ref 原引用、file 安全文件名、bytes 整数、sha256 小写摘要、approved 布尔值。旁边 files/ 放同名原图。安装 server 锁定依赖后执行 node scripts/prepare-attachments.mjs /private/manifest.json /private/derived/photos.sql，用上述隔离命令替换 SQL 文件。工具复核路径、大小、摘要、解码、家庭归属和冲突。单批最多 500 张，输出为衍生 JPEG，不能替代原件归档。

身份文件由受信管理员保管，含 appId 和 approvedMappings 数组。每行仅在已核验微信身份和历史内部 ID 的情况下填写 userId、openId、name、existing、approved。existing 为旧成员时填 true，获准的全新账户才填 false。业务 owner_id 不等于 OpenID。昵称、头像、手机号不能用来猜测映射。禁止收集他人登录码。先确认 HMAC 与目标配置一致，再在受控终端由管理员注入 MI_WECHAT_APP_ID 与 MI_WECHAT_IDENTITY_HMAC_KEY。运行 node scripts/prepare-identities.mjs /private/approved.json /private/derived/approved.sql。经批准的隔离库导入语句将上例第一句换为 SET mi.identity_scope='approved'，文件换为 approved.sql。只存 HMAC 索引，不输出原始 OpenID。重复映射、身份冲突、错误成员状态停止导入。未提供合法关系时维持 403。

## 切换与回退

1. 保持旧云不变，先做独立备份和恢复。对新库核对 12 表行数、序列、最近与最早日期、家庭数、库存及历史、照片、各角色权限、跨家庭拒绝、重放零增量。差异必须为零或有明确书面解释。
2. 先在隔离域名、两台手机体验版验收。冻结旧写入，重新导出最后快照并在新空卷重演，保存前后校验报告。切换、解绑、生产写入分别须批准。
3. 切换失败立即停新写入，保全增量，隔离恢复。只有旧服务仍可用且写入差异已核对才经批准回切，不能无条件回滚旧云。无权限时保留两个环境并进入只读维护。
