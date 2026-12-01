# 小咪 V3.1 P1 · 三态主题（跟随系统 / 强制浅色 / 强制深色）交付证据

隔离工作区：`D:/Code/Orca/workplaces/mi-toolbox/fix-dark-state-action`（分支 `liuxianbo132/fix-dark-state-action`，未 commit / 未 push / 未建 PR）。
主工作区 `D:/Code/Project/mi-toolbox` 全程只读，未改动。

## 1. 实现要点

- 主题来源从 `@media (prefers-color-scheme: dark)` 改为「JS 解析 + 根节点作用域」：
  - `app.wxss` 定义 `page, .theme-light` 与 `.theme-dark` 两个变量作用域；`app.js` 解析出 `light|dark` 后写进每个页面根节点的 `themeClass` 和 custom-tab-bar 的 `theme`。
  - 每个页面 `onShow` 调 `theme.applyPage(this)`：写根节点 class、`wx.setNavigationBarColor`、`wx.setBackgroundColor`（含顶部/底部露底色）、同步 tab。
  - `utils/theme.js` 负责 `mi_theme_mode_v1` 存储、系统外观读取、模式解析与原生外观下发。
  - `onLaunch` 先读存储再解析：`system` 用 `wx.getSystemInfoSync().theme`；`light|dark` 忽略系统值。
  - `wx.onThemeChange` 常驻注册：`system` 模式重新解析并应用；手动模式忽略系统值，并把原生导航栏颜色重新压回手动主题（下一帧补一次，抵消微信按 `theme.json` 的重绘）。
  - 设置页「我的 → 偏好与数据 → 主题」为三段式控件（`aria-role="radiogroup"/"radio"` + `aria-checked`），选中即写存储并立即应用；登录前也能用（与大字模式共用同一模板）。视觉隐藏使用 Cocos/微信默认的 `setting-row` 布局，触控高度 ≥72rpx，大字模式 ≥88rpx。
- 共用组件统一走继承变量：`state-view` 的实底按钮用 `--state-action-bg`（深色 #3f7148，白字 5.73:1），`wechat-login-panel`、`batch-form` 的浅色硬编码改为「变量 + 原字面值回退」，浅色外观零变化。
- 首页 / 库存页的暖色光晕、标题墨色、卡片描边改为 `--glow-*` / `--home-ink*` / `--card-border`，浅色回退到原字面值，深色下才换成暗色（否则强制深色时顶部仍是奶油色）。
- 根节点补 `min-height: 100vh`：内容不足一屏时由根节点承载深色底，避免露出浅色 `page`。

### 截图暴露并修复的缺陷

首轮模拟器截图里导航栏已是深色，但页面与卡片仍是浅色：`--color-card: var(--warm-surface)` 这类别名令牌在 `page` 上完成 `var()` 替换，只覆盖后代元素的 `--warm-*` 不会改变已解析的 `--color-*`。已在 `.theme-dark` 内重新声明 `--color-bg/--color-card/--color-text-1/--color-text-3/--color-primary/--color-primary-ink`，并在 `scripts/verify-theme.js` 增加断言防止回归。

## 2. 改动文件清单（相对主工作区）

| 类型 | 文件 |
| --- | --- |
| 新增 | `utils/theme.js`、`scripts/verify-theme.js` |
| 主题核心 | `app.js`、`app.wxss`、`custom-tab-bar/index.js`、`custom-tab-bar/index.wxml`、`custom-tab-bar/index.wxss` |
| 共用组件 | `components/state-view/state-view.wxss`、`components/wechat-login-panel/wechat-login-panel.wxss`、`components/batch-form/batch-form.wxss` |
| 页面挂载（13 个页面：根节点 `{{themeClass}}` + onShow + 引入 theme） | `pages/adherence`、`pages/allergy`、`pages/home`、`pages/inventory`、`pages/item-form`、`pages/item`、`pages/locations`、`pages/medication`、`pages/plan-form`、`pages/profile`、`pages/records`、`pages/scan`、`pages/trash` |
| 设置页 UI | `pages/profile/profile.wxml`、`pages/profile/profile.js`、`pages/profile/profile.wxss` |
| 首页/库存顶部配色令牌化 | `pages/home/home.wxss`、`pages/inventory/inventory.wxss` |
| 测试 | `package.json`（`npm test` 追加 `verify-theme.js`）、`scripts/verify-v3-session.js`（require 桩改为返回真实 theme 模块） |

未改：`app.json` 的 `darkmode` / `themeLocation`、`theme.json`、`project.config.json`（隔离 AppID 只在临时副本里替换，见第 3 节）。

## 3. 五组场景实测

模拟器环境：微信开发者工具（macOS 模拟器视图，iPhone 12/13 Pro，SDK 3.18.0），**当前系统外观固定为浅色**，CLI 无法切换模拟器外观。

因此：
- 真实系统浅色的场景用模拟器直接点选验证。
- 需要「系统深色」的分支，用 `miniProgram.mockWxMethod('getSystemInfoSync', { theme: 'dark' })` 改变应用的系统外观输入，再调用 `getApp().initTheme()` 重新走同一解析函数；**这不是真实系统切换**，只能证明解析与渲染，不能替代 owner 手动切模拟器外观。
- 模拟器跑在临时副本 `C:/Users/Cl/AppData/Local/Temp/mi-theme-e2e`（AppID 替换为 `wx4703afcc8d89627f`，`npm ci` + `cli build-npm`）；工作区 `project.config.json` 仍是原 AppID，未写任何生产库。
- 合规说明：临时副本的 `project.config.json` 在后续源码同步时被覆盖回生产 AppID，有两次自动化运行实际用的是生产 AppID 的**未登录**界面（无 session、无数据读写，截图均为登录页）；本轮已改回隔离 AppID `wx4703afcc8d89627f` 并重启。

| # | 场景 | 怎么测的 | 结果 | 截图 |
| --- | --- | --- | --- | --- |
| 1 | 系统浅色 + 强制深色 | 模拟器当前就是浅色系统，在设置页点「深色」（同页真实切换，不 reLaunch） | **通过**：`globalData.theme=dark`、根节点 `theme-dark`、导航栏 #171512、页面 #171512、卡片 #24211d、tab 深色 | `shots/02-…forced-dark.png`、`03`~`06`、`07` |
| 2 | 系统深色 + 强制浅色 | owner 手动切模拟器外观 light→dark，应用保持「浅色」，真实 `wx.onThemeChange` | **通过（真实事件）**：主题/根节点/导航栏/页面全部保持浅色 | `shots/live/03-system-light-to-dark.png`、`04-forced-light-inventory.png` |
| 3 | 跟随系统：双向切换 | owner 手动切换 dark→light→dark，应用处于「跟随系统」，真实 `wx.onThemeChange` | **通过（真实事件）**：dark→light→dark 根节点与导航栏同步 | `shots/live/05-follow-system-dark.png`、`06-system-dark-to-light.png`、`07-system-light-to-dark.png` |
| 4 | 手动模式下系统变色仍保留手动选择 | 手动「深色」下 owner 连续切换系统 dark→light→dark→light，真实 `wx.onThemeChange` | **通过（真实事件）**：四次系统变化后仍保持 dark、根节点 `theme-dark` | `shots/live/09`、`10`、`11` |
| 5 | 杀进程/重启后恢复上次选择 | `cli close` 关闭小程序工程 → `cli auto` 冷启动 → 重新读取 | **通过**：存储 `mi_theme_mode_v1=dark`，冷启动后 `themeMode=dark`、根节点 `theme-dark`、深色界面 | `shots/14-restart-restore-dark.png`、`logs/restart-before.json`、`logs/restart-after.json` |

每张截图的像素抽样见 `logs/pixel-samples.txt`（导航栏 / 页面底 / 卡片 / tab / 底部露底）：

```
01-profile-follow-system-light     nav #faf5ec tab #fefbf6
02-profile-system-light-forced-dark nav #171512 page #171512 card #24211d tab #221f1b
03-tab-home-forced-dark            nav #1d1a16 page #221e19（首页是自定义导航）
04-tab-inventory-forced-dark       nav #1b1815 page #171512（库存是自定义导航）
05-tab-medication-forced-dark      nav #171512 page #171512
06-tab-profile-forced-dark         nav #171512 page #171512 card #24211d
07-state-view-forced-dark          nav #171512 page #171512（error 空态 + 深绿按钮）
08-profile-system-dark-forced-light nav #faf5ec page #faf5ec card #fffdfa
09-state-view-forced-light         nav #faf5ec page #faf5ec（浅色空态按钮）
14-restart-restore-dark            nav #171512 page #171512 card #24211d
```

场景明细日志：`logs/scenario-log.json`（27 条记录，含每次的 `page`、`rootClass`、`mode`、`theme`、`system`）。
自包含的解析/事件/持久化单测：`npm test` 里的 `verify-theme.js`（覆盖五组场景的判定逻辑，包括真实 `onThemeChange` 回调在被调用时的分支）。

### 需要 owner 手动复核

1. ~~把模拟器外观切到「深色」后重跑场景 2/3/4~~ 已于 2026-12-01 07:02–07:04 由 owner 手动切换 5 次完成，见第 7.2 节。
2. 真机（iOS/Android）检查原生导航栏、下拉/上拉露底色与安全区。
3. 登录后带数据检查四个 Tab（首页统计卡、库存列表、用药打卡、我的家庭）在深色下的对比度；本次截图均为未登录态，物品详情用注入 `loadState=error` 的空态验证共用组件。
4. 底部 tab 图标是静态 SVG（未选中 `#8E8E93`、选中 `#307041`）。深色下选中图标用 `filter: brightness(1.7)` 提亮，未替换素材；若要精确配色需新增深色图标资源（本次按要求未生成图片素材）。

## 4. 命令结果

| 命令 | 结果 |
| --- | --- |
| `npm test` | 退出码 0，全部 PASS（含新增 `PASS: 三态主题解析…` 三条），完整输出 `logs/npm-test.log` |
| `git diff --check` | 退出码 0，stdout 为空（无空白错误）；stderr 只有 Git 的 `LF will be replaced by CRLF` 行尾提示（`logs/git-diff-check.log`） |
| `node docs/evidence/2026-12-01-theme-modes/harness/contrast.js` | `logs/contrast.txt`：导航栏 19.34:1 / 18.22:1，空态按钮 5.97:1 / 5.73:1，分段选中 5.14:1 / 6.31:1，tab 选中 4.94:1 / 6.31:1 |
| `git status --short` / `git diff --stat` | `logs/git-status.log` |

## 5. 复现方式

```sh
# 1) 静态与逻辑自检
npm test
node docs/evidence/2026-12-01-theme-modes/harness/contrast.js

# 2) 模拟器实测（需要本机微信开发者工具已登录）
#    a. 复制工作区到临时目录，把 project.config.json 的 appid 换成隔离 AppID
#    b. npm ci && 开发者工具执行 build-npm
#    c. 启动自动化：cli auto --project <临时目录> --auto-port 9420 --port <IDE端口>
#    d. 运行驱动（需先 npm i miniprogram-automator）
NODE_PATH=<automator 的 node_modules> node docs/evidence/2026-12-01-theme-modes/harness/drive.js
#    e. 重启恢复：cli close --project <临时目录>，再 cli auto，然后
NODE_PATH=<automator 的 node_modules> node docs/evidence/2026-12-01-theme-modes/harness/restart.js after
```

## 6. 回滚办法

全部改动未提交，最小回滚：

```sh
git checkout -- app.js app.wxss package.json custom-tab-bar components pages scripts/verify-v3-session.js
rm -f utils/theme.js scripts/verify-theme.js
rm -rf docs/evidence/2026-12-01-theme-modes
```

`app.json`、`theme.json`、`components/state-view/state-view.wxss` 中的深色基线属于上一交付，本次未重做；若只回滚本次功能，保留这三个文件的现状即可。

## 7. 真实 `wx.onThemeChange` 联动观察（未 mock）

在 owner 手动切换模拟器自带外观的窗口内，用 `harness/live-monitor.js` 保持自动化连接（在 appservice 额外注册一个只做记录的 `wx.onThemeChange` 观察者，每 250ms 轮询 `wx.getSystemInfoSync().theme`，变化后等 0.7s 抓图、采样像素、读根节点 class）。脚本按第 1 次变化 → 场景 2、第 2/3 次 → 场景 3 双向、第 4 次起 → 场景 4 自动推进。

### 7.1 第一次尝试（05:24–05:49）：0 次变化

`theme` 全程 `light`，原生事件 0 个，应用保持强制浅色。当时 owner 尚未开始切换，本轮作废，`logs/live-events.json` 已被内网重跑覆盖。

### 7.2 第二次尝试（06:50–07:04，真实事件，5 次系统切换）

| 时间 | 系统 | 模式 | 应用主题 | 根节点 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 07:02:30 | light→dark | 浅色 | light | `theme-light` | 场景 2：强制浅色不受系统影响 |
| 07:02:35 | dark | 跟随系统 | dark | `theme-dark` | 切到跟随系统后立即取 deep |
| 07:02:48 | dark→light | 跟随系统 | light | `theme-light` | 场景 3：跟随系统 → 浅 |
| 07:03:22 | light→dark | 跟随系统 | dark | `theme-dark` | 场景 3：跟随系统 → 深 |
| 07:03:23 | dark | 深色（手动） | dark | `theme-dark` | 建立场景 4 基线 |
| 07:03:38 | dark→light | 深色（手动） | **dark** | `theme-dark` | 场景 4：手动锁定，忽略系统 |
| 07:03:58 | light→dark | 深色（手动） | **dark** | `theme-dark` | 场景 4 复验 |
| 07:04:01 | dark→light | 深色（手动） | **dark** | `theme-dark` | 场景 4 复验 |

每次变化都伴随一个真实的 `wx.onThemeChange` 事件（`events` 字段依次为 dark、light、dark、light、dark、light），证明是原生事件驱动而非轮询赋值。

截图与像素（`shots/live/`，`nav/page/card/tab/bottom`）：

| 截图 | 场景 | nav | page | card | tab | bottom |
| --- | --- | --- | --- | --- | --- | --- |
| `03-system-light-to-dark.png` | 2 profile | #faf5ec | #faf5ec | #fffdfa | #fefbf6 | #a9a9a9 |
| `04-forced-light-inventory.png` | 2 业务页 | #fbf2e7 | #faf5ec | #faf5ec | #fefbf6 | #a9a9a9 |
| `05-follow-system-dark.png` | 3 | #171512 | #171512 | #24211d | #221f1b | #ababab |
| `06-system-dark-to-light.png` | 3 | #faf5ec | #faf5ec | #fffdfa | #fefbf6 | #a9a9a9 |
| `07-system-light-to-dark.png` | 3 | #171512 | #171512 | #24211d | #221f1b | #ababab |
| `08-manual-dark-baseline.png` | 4 | #171512 | #171512 | #24211d | #221f1b | #ababab |
| `09-system-dark-to-light.png` | 4 | #171512 | #171512 | #24211d | #221f1b | #ababab |
| `10-system-light-to-dark.png` | 4 复验 | #171512 | #171512 | #24211d | #221f1b | #ababab |
| `11-system-dark-to-light.png` | 4 复验 | #171512 | #171512 | #24211d | #221f1b | #ababab |

- 没有白帧：所有帧的 nav/page/card/tab 都是目标主题色，没有出现整帧 #ffffff；`bottom #a9a9a9/#ababab` 是模拟器设备边框，不属于页面。
- 07:02:35 那次模式切换用 `getApp().setThemeMode('system')` 直接调用应用接口（为避开 5–10 秒切换节奏），设置页分段控件在返回 profile 后由 onShow 同步为「跟随系统」，截图 05 可见选中态正确。
- 该轮监控在 07:04 后因会话中断没有写 `end` 记录，`logs/live-events.json` 保留 21 条记录（最后一条 07:04:01 的 native-event）。

复跑：`AUTO_WS=ws://127.0.0.1:<端口> NODE_PATH=<automator node_modules> node docs/evidence/2026-12-01-theme-modes/harness/live-monitor.js`（默认 25 分钟，`LIVE_MAX_MS` 可调）。
