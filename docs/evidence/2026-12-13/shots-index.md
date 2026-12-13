# RC6 修后补图存证（2026-12-13 22:30–22:40）

## 一、环境（全部本机隔离，未连生产）

| 项 | 实际情况 |
| --- | --- |
| 后端 | 隔离栈 `mi-family-trial` 的数据卷与网络，另起单容器 `mi-shots-api`（镜像 `mi-codex:rc6`）监听 `127.0.0.1:45630`，仅在该容器内开启 `NODE_ENV=development` + `MI_ENABLE_DEV_LOGIN=1`；原 api 容器未改动 |
| 健康 | `GET /health` → `{"ready":true}`；`POST /auth/development {"account":"a"}` → `mi-local-a` |
| 数据 | 隔离库 household 1，种子脚本 `seed-shots.sql`（8 物品 / 9 批次 / 1 用药计划 / 13 打卡，全部合成） |
| 模拟器 | `scripts/build-mini.mjs simulator http://127.0.0.1:45630 <临时目录> --registered-devtools`，`urlCheck=false`，不含 WorkBuddy SDK |
| 自动化 | `cli.bat auto --project <临时目录> --auto-port 9424`，miniprogram-automator 连接 9424 |
| 设备 | 375×812 模拟器窗口（DevTools 当前设备档），浅色普通 / 深色大字 |

## 二、目录与覆盖

| 目录 | 内容 | 结果 |
| --- | --- | --- |
| `rc6c-375-light/` | 13 路由全截图 + result.json（条目 4 儿童钙片） | 13/13 ok，issues 空，errors 空 |
| `rc6c-375-dark-large/` | 同上，深色 + 大字 | 13/13 ok |
| `states-375-light/` | 滚动底部 4 页 + 筛选抽屉 + 回收站非空 + 错误态 + 未登录 + 超长名称详情 | 9 张 + states.json，全部成功 |
| `states-375-dark-large/` | 同上，深色大字 | 9 张 + states.json，全部成功 |

页面清单（两套全路由）：home、inventory、item、item-form、locations、records、trash、scan、medication、plan-form、adherence、allergy、profile。

## 三、本轮 5 项修正的实拍复核

| 修正 | 证据图 | 观察结果 |
| --- | --- | --- |
| item 底部安全区 | `states-375-dark-large/item-bottom.png` | 「移入回收站」按钮与 Home Indicator 之间有留白，未贴底 |
| item 头像浅底 | `states-375-dark-large/item9-longname-top.png` | 图稿底板为浅暖圆角，无黑底、无棋盘格 |
| item 超长名称 | 同上 | `Gateway fixture 2357aa24-… edited` 大字模式 4 行（修前 8 行），全名保留、无截断省略 |
| item-form 降级提示 | `rc6c-375-light/item-form.png` | 提示文字左右内缩，与卡片内容对齐，不再贴屏幕最左 |
| adherence 大字柱状图 | `rc6c-375-dark-large/adherence.png` | 12/7–12/13 日期与「无数据」完整显示，无卡片边界裁切 |
| profile 深色禁用保存 | `rc6c-375-dark-large/profile.png` | 保存按钮为深色实底 + 浅字，可辨识 |
| 扫码按钮图标 | 各页底部导航 | 角标描边加粗，白线在绿色圆底上更清晰 |
| profile 底部遮挡 | `states-375-dark-large/profile-bottom.png` | 主题分段控件、导出数据、退出登录全部露出，TabBar 未压 |
| plan-form 底部遮挡 | `states-375-dark-large/plan-form-bottom.png` | 时间点与「保存计划」均可见 |
| 未登录 / 错误态 | `states-375-*/login-panel.png`、`trash-error.png` | 登录面板与错误态正常渲染 |

## 四、未完成项

**390px 宽屏**：DevTools 设备档由可见窗口的模拟器选择器控制，CLI 与 miniprogram-automator 都没有切换设备的接口（`wx.setWindowSize` 已废弃，调用返回 `fail deprecated`）；本轮环境里 PowerShell 的 `Add-Type` 被安全策略拦截，无法做窗口级自动化。因此只完成 375×812 两套。需要时二选一：在可见窗口把设备切到 390（iPhone 12/13 档）后我立即重跑同一命令；或接受 375 作为修后基准，390 沿用 `docs/evidence/2026-12-12/390-light` 的修前对照。

## 五、复现

```bash
# 后端（与本次一致的单容器方式）
docker run -d --name mi-shots-api --network mi-family-trial_edge -p 127.0.0.1:45630:3000 \
  --env-file <含 NODE_ENV=development 与 MI_ENABLE_DEV_LOGIN=1 的运行时 env> mi-codex:rc6
docker network connect mi-family-trial_internal mi-shots-api
docker exec -i mi-family-trial-db-1 psql -U mi_admin -d mi_toolbox -v ON_ERROR_STOP=1 \
  < docs/evidence/2026-12-13/seed-shots.sql

# 模拟器 + 截图
node scripts/build-mini.mjs simulator http://127.0.0.1:45630 "$TEMP/mi-sim" --registered-devtools
"D:\微信web开发者工具\cli.bat" auto --project "%TEMP%\mi-sim" --auto-port 9424
node scripts/verify-mini-ui.js 9424 docs/evidence/<新目录> light normal 4
node scripts/verify-mini-ui.js 9424 docs/evidence/<新目录> dark large 4
node scripts/capture-rc6-states.mjs 9424 docs/evidence/<新目录> light normal 9
node scripts/capture-rc6-states.mjs 9424 docs/evidence/<新目录> dark large 9
```

注意：`verify-mini-ui.js` 与 `capture-rc6-states.mjs` 都要求输出目录事先不存在；`capture-rc6-states.mjs` 最后一步会清会话，跑下一套前需先调用 `getApp().loginWithWechat()` 重新登录。

## 六、清理

- 含凭据的临时 env 文件已删除。
- `mi-shots-api` 容器为本轮临时件，复验结束后执行 `docker stop mi-shots-api && docker rm mi-shots-api` 即可移除，不影响 `mi-family-trial` 原容器与数据卷。
- 临时模拟器目录在 `%TEMP%` 下，可随时删除。
