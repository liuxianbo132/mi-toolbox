# 小咪工具箱 V3.1 · 独立版 RC6

运行入口以本目录 DEPLOYMENT.md 为准。包号仍为 3.0.0。2026-12-12 的增量基于 b479e09，归档清单标识工作区版本。

## 请求路径

原生微信小程序 → HTTPS 443 → 宿主 Nginx → 127.0.0.1:45510 Fastify → 内网 PostgREST v16.6 → PostgreSQL 17 命名卷。服务端出网仅微信登录需要。PostgREST 管理端口 3001、数据端口 3000、数据库 5432 均不映射。/health 返回 200 且 ready 为 true 代表内部 /ready 可用。登录与业务另验。

- app.js / utils/backend-environment.js 根据构建、AppID 和环境校验入口。家庭试用仅 trial HTTPS 或开发工具的 develop。配置错误时不读取旧会话。旧云适配器保留供明确回退，默认不连旧云。scripts/build-mini.mjs 生成目录剔除旧 SDK、旧域名、开发登录和服务端代码。
- wx.login → POST /auth/wechat 只提交临时 code。服务端调用[微信 code2Session](https://developers.weixin.qq.com/miniprogram/dev/server/API/user-login/api_code2session.html)，只取本 AppID 下的 OpenID。用独立 HMAC 密钥生成索引。mi_local_wechat 仅执行经批准的身份绑定函数，未知或多义身份拒绝。无真实映射时服务不会开放注册。
- JWT HS256，12 小时，校验受众、签发时间、过期时间、身份与角色。家庭会话按 AppID + origin 隔离。进入会话检查时剩余五分钟内复用一次 wx.login 续期，不重放业务写入。已过期重新登录。POST /auth/logout 撤销本设备凭证，数据库仅存摘要与到期时间。离线退出清本机并告知残余时限。
- utils/data-access.js 保留列白名单，Fastify 限制表、RPC、方法、按 ID 改删。PostgREST 以 authenticated 访问，成员关系及角色在 RLS 与 RPC 复核。家庭只允许一个有效成员关系，普通成员退出后可加入另一家，管理员不能直接退出。共享家庭可读健康档案，写过敏档案限本人或管理员。
- SQL 初始化由 server/src/init.ts 排序执行，版本 1 覆盖基础表和 01–12 业务迁移，跳过云端定时脚本。14 身份、15 私有物品照片、16 写权限、17 退出撤销均在初始化事务和互斥锁内升级。mi_local_job 每五分钟将逾期 pending 标为 missed，登录开启时清理过期撤销记录。用药记录不提供诊断。
- 每件物品可保存一张家庭照片。wx.request 发送 JSON，服务端限制图片输入 2 MiB、1600 万像素，JPEG/PNG 解码去元数据，最长边 960，输出 JPEG 不超过 1 MiB。照片跟随物品可见性并随数据库备份。没有公共文件地址。
- 库存首次入库、计划保存有请求幂等键，打卡由 RPC 处理。库存编辑和追加日志仍有独立请求，流水属于辅助记录，不能作为强一致审计账本。计划、批次和确认记录以数据库为准。
- 家庭版未接入外部图像识别或微信订阅发送。扫码未命中可以手动录入。首页展示临期、过期、补货与用药信息。没有后台消息送达承诺。
