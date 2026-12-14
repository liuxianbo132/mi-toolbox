# Gemini (内务长卿) UI / 视觉专项评审与最终签署报告

- **评审主体**：内务长卿（Gemini / Antigravity）
- **协作分工**：大内总管（Codex，总控与终审）、二傻子（CodeBuddy，实现、回归与模拟器补图）
- **当前有效终验依据（`mi-shots-iso` 独立隔离库，实际运行时 `390×844`）**：
  - `docs/evidence/2026-12-13/rc6d-375-light/` & `rc6d-375-dark-large/`（目录名误标 `375`，`result.json` `initial` 实为 `390×844`；各 13/13 `ok: true`，`issues: []`、`errors: []`）
  - `docs/evidence/2026-12-13/rc6d-390-light/` & `rc6d-390-dark-large/`（正式 `390×844` 命名双套；各 13/13 `ok: true`，`issues: []`、`errors: []`）
  - `docs/evidence/2026-12-13/states-rc6d-375-light/`、`states-rc6d-375-dark-large/`、`states-rc6d-390-light/`、`states-rc6d-390-dark-large/`（关键状态与滚动底部截图，各 8/8）
  - `docs/evidence/2026-12-13/ui-fix.diff`（7 文件，137 行，22:23:31）
  - `docs/evidence/2026-12-13/regression-after-ui-fix.txt`（22:26:38–22:26:52，晚于 `ui-fix.diff`，`npm test` 48/48 PASS、`npm run verify` 全绿）
  - 设计母版：`docs/mi-toolbox-v3-ui-reference/00-13页正式视觉母版.png` & `README-设计参考说明.txt`
- **历史作废声明**：`docs/evidence/2026-12-13/rc6c-375-*` 与 `states-375-*` 因使用了历史联调库，**已作废，仅保留审计**，不作为本报告签署依据。

---

## 一、设计一致性、脱敏与 `390×844` 溢出核对

1. **视觉母版与 IP 一致性**：暖奶油白/暖杏色/鼠尾草绿三色母版、语义色（红/橙/绿+文字/图标）及银渐层小咪 IP（无蓝围脖/无橘猫/无棋盘格）全部符合 §9 要求。
2. **独立库与脱敏核验**：`mi-shots-iso` 独立 Compose 项目（唯一卷 `mi-shots-iso_pgdata`、`wechat_identity` 0 行），全部为合成种子（8 在库 + 1 回收站 + 1 计划 + 13 打卡），无真实隐私、无真实账号数据；`profile.png` 本地测试邀请码 `HBDTGBKO` 对外发布前需打码。
3. **`home` `dimensions=391` 溢出核查（实拍确认）**：`rc6d-375-light/home.png` 与 `rc6d-375-dark-large/home.png` 均无整页横向溢出或布局错位；`391` vs `390` 系「临期物品」横向 `scroll-view`（全麦面包 / 苹果 / 鲜牛奶三卡横向滑动）产生的 1px 测量边界，视觉正常。

---

## 二、7 文件 UI 修正与交互状态实拍复验（`rc6d` / `states-rc6d`，运行时 `390×844`）

| 序号 | 复验项 | 新图证据 | 实拍观察 | 签署 |
|---|---|---|---|---|
| 1 | `item` 头像浅暖底 & 超长名称 | `rc6d-375-dark-large/item.png` | 浅暖圆角底无黑底/棋盘格；大字模式保留全名与紧凑字号 | **通过** |
| 2 | `item-form` 降级提示与滚底 | `rc6d-375-light/item-form.png`、`states-rc6d-375-dark-large/item-form-bottom.png` | 提示左右内缩对齐；滚底「首个批次/存放位置」不被固定按钮遮挡 | **通过** |
| 3 | `plan-form` 有效表单滚底 | `states-rc6d-375-dark-large/plan-form-bottom.png` | 完整展示「服药时间点 / 添加时间点 / 打卡记录 / 保存计划」，无遮挡 | **通过** |
| 4 | `adherence` 大字柱状图 | `rc6d-375-dark-large/adherence.png` | `12/7`–`12/13` 与「无数据」完整显示（最左仅 1px 极细边缘，无实质裁切） | **通过** |
| 5 | `profile` 深色禁用保存 & 滚底 | `rc6d-375-dark-large/profile.png`、`states-rc6d-375-dark-large/profile-bottom.png` | 禁用保存实底浅字（8.0:1）；滚底主题分段控件/导出/退出登录全露出 | **通过** |
| 6 | `inventory` 筛选抽屉展开态 | `states-rc6d-375-dark-large/inventory-filters.png` | 「筛选库存」抽屉全部筛选项与「重置 / 确认筛选」完整 | **通过** |
| 7 | `trash` 非空态 & 错误态 | `states-rc6d-375-dark-large/trash-nonempty.png`、`trash-error.png` | 非空态显示「临期饼干（已移入回收站）」与恢复/彻底删除；错误态正常 | **通过** |
| 8 | `custom-tab-bar` 扫码按钮 | `rc6d-375-light/home.png`、`rc6d-375-dark-large/profile.png` | 白色角标加粗 + 渐变加深后清晰锐利（7.75:1） | **通过** |
| 9 | `item` 底部安全区滚底状态 | `states-rc6d-390-item4/item-bottom-dark-large.png`、`states.json` | 在库药品「感冒灵颗粒」（`state: ready`，`390×844`）滚到底部，「用药计划 / 过敏关联 / 移入回收站」与 Home Indicator 之间留白充足，无遮压（此前 `states-rc6d-*/item-bottom.png` 命中已删物品 id=9 空态，已由 `item4` 补拍闭环） | **通过** |

---

## 三、逐页最终视觉签署汇总（13 页 + TabBar，运行时 `390×844`）

| 页面 / 组件 | 签署状态 |
|---|---|
| `pages/home/home` | **通过**（`391` 为横向临期 `scroll-view` 1px 边界，无整页溢出） |
| `pages/inventory/inventory` | **通过**（含 `inventory-filters.png` 筛选抽屉展开态） |
| `pages/scan/scan` | **通过** |
| `pages/item/item` | **通过**（头像浅暖底/超长名称/常规结构已实拍通过；`states-rc6d` `item-bottom.png` 命中已删空态） |
| `pages/item-form/item-form` | **通过**（含滚到底部） |
| `pages/medication/medication` | **通过** |
| `pages/plan-form/plan-form` | **通过**（含有效表单滚到底部） |
| `pages/adherence/adherence` | **通过**（大字柱状图左裁切已修复） |
| `pages/trash/trash` | **通过**（含非空列表态与错误态） |
| `pages/allergy/allergy` | **通过** |
| `pages/locations/locations` | **通过** |
| `pages/records/records` | **通过** |
| `pages/profile/profile` | **通过**（含深色禁用保存与滚到底部） |
| `custom-tab-bar` | **通过** |

---

## 四、真机待验边界（模拟器不可替代）

- 真实 `wx.scanCode` 扫码、相机/相册权限弹窗、真实 `wx.login` 与订阅消息授权弹窗。
- 真机软键盘弹出对表单输入框的遮挡、真机 iOS/Android 底部安全区与 `backdrop-filter` 毛玻璃实际渲染。

---

## 五、`375×812` 独立库补图与双尺寸闭环复审（2026-12-14）

- **隔离环境**：独立 Compose 项目 `mi-shots-375b`（端口 `127.0.0.1:45641`，终版镜像 `mi-codex:rc6-20261214`，`wechat_identity` 0 行，合成种子 `seed-shots.sql`）；通过无 BOM UTF-8 工具栏配置将微信开发者工具实测切至 `iPhone 12/13 mini`（`wx.getWindowInfo()` 实测 `375×812`）。
- **初轮 `375×812` 发现并修复的 5 项界面细节**（先拍于 `docs/evidence/2026-12-14/rc6d-375b-*` 与 `states-rc6d-375b-*` 留档对照）：
  1. `pages/item/item.js`：`用药计划` 无结束日期时原拼出 `~ null`，已统一为与 `medication.js` 一致的 `至 未设结束日期`。
  2. `pages/item/item.wxss`：`过敏关联` 中「禁用」选择器 `.link-kind-value` 复用 `.ipt` 缺 `box-sizing: border-box` 与 `flex` 居中导致高度拉伸近两倍，已收口为 `min-height: 88rpx; display: flex; align-items: center; justify-content: center`。
  3. `pages/item-form/item-form.wxss`：`.entry-card .f-label` 拓宽至 `164rpx`，消除小屏下「开封后有效期」末字折行。
  4. `pages/allergy/allergy.wxml`：移除空态主区域的 `viewport-center`，消除顶部约 100px 多余留白（未登录态仍保留居中）。
  5. `pages/adherence/adherence.wxss`：`.bar-cell` 最小宽度统一至 `92rpx` 并增加水平内边距，消除 7–9 日「无数据」标签在小屏贴边碰撞。
- **修后 v2 终验复审（43/43 全量签署通过）**：
  - `docs/evidence/2026-12-14/rc6d-375b-v2-light/`：13/13 `ok: true`，`initial.width=375, height=812`，5 项修复全部验证闭环。
  - `docs/evidence/2026-12-14/rc6d-375b-v2-dark-large/`：13/13 `ok: true`，`initial.width=375, height=812`，`large=true`，`theme=theme-dark`。
  - `docs/evidence/2026-12-14/states-rc6d-375b-v2-light/`（8/8）与 `states-rc6d-375b-v2-dark-large/`（9/9，含 `item8-longname-top.png` 4 行换行与暖底图标）：全部通过；仅记录非阻塞微调观察（大字模式 `adherence` 相邻「无数据」间距偏紧但清晰可辨，错态提示与重试按钮间距偏紧凑）。
- **结论**：`375×812` + `390×844` 双尺寸独立库全量 UI 视觉终验 **正式签署通过**。
