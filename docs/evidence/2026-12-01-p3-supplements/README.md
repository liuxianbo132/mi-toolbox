# 小咪 V3.1 P3 · 原补充项五件交付证据

隔离工作区：`D:/Code/Orca/workplaces/mi-toolbox/clam`（分支 `liuxianbo132/clam`，基于 `6dab0a0`，未 commit / 未 push）。
主工作区 `D:/Code/Project/mi-toolbox` 全程只读，未改动。模拟器实测在临时副本
`C:/Users/Cl/AppData/Local/Temp/mi-toolbox-v3-test-eatHn2`（隔离 AppID `wx4703afcc8d89627f`，测试云），实测后已 `cli close`。

docs/ 与 PROGRESS.md 里没有这五项更原始的验收定义（只有任务书引用过的两处：首页「长名称最多两行」口径、11-30 报告的未登录建议），故第 2/3/5 项为**自定口径**，逐项写明如下。

## 1. 库存长名称 —— 完成

**理解口径**：沿用首页既有口径「卡片内名称最多两行，超出省略号截断，完整名称进物品详情查看」。库存两列卡片、首页卡片在普通与大字模式下都两行截断；详情页标题不截断、可换行看全名。

**改动**：
- `pages/inventory/inventory.wxss`：`.inv-card-name` 的两行 `-webkit-line-clamp: 2` 从「仅普通字号」选择器（`:not(.large-text)`）提升为恒定规则，大字模式下同样两行，避免超长名撑高卡片挤压邻卡（修复 2026-11-27 证据里「4 行换行挤压」的遗留项）。
- 首页 `.home-item-name`、详情 `.detail-name` 已有正确行为（两行截断 / 全名换行），静态自检固化，不改。

**证据**：`shots/01-inventory-longname-light.png`、`02-…-dark.png`（两列卡片两行截断、卡片等高、深色可读）、`03-item-detail-fullname-light.png`、`04-…-dark.png`（45 字长名完整可读）。实测物品：`[TEST]release-expiry-20261123-超长名称回归验证用物品名称一二三四五六七八九十`（item-form 真实保存，测试云）。

## 2. 统一状态反馈 —— 完成

**理解口径（自定）**：成功反馈 = `wx.showToast({ icon: 'success' })`，文案用「已 ××」完成态；失败 / 待确认 / 部分成功 = `icon: 'none'`，文案必须说清结果与下一步（部分成功范式：「已保存文件，分享未完成」）。横幅（conflict-banner / saveError）与内联提示只用于表单校验和加载态，不与 toast 混用语义。toast 是原生组件，浅深两态天然可读；内联文案颜色全部走语义令牌。

**改动**：
- `pages/profile/profile.js`：`handleShareOutcome` 与重新分享的「已发送」由 `icon: 'none'` 统一为 `icon: 'success'`（完成态）；两条部分成功提示（「已保存文件，可重新分享」「已保存文件，分享未完成」）保留 none 并保持说明文案。

**证据**：`shots/07-batch-opened-toast-light.png`（开封成功 toast 实拍）；静态自检 `scripts/verify-v31-p3.js` 断言全站 toast 必须显式 `icon: success|none`（含 trash.js 变量出口的字面量约束）、success 文案为「已 ××」完成态。未改横幅/内联：表单校验语义本就不同，属口径声明而非缺陷。

## 3. 批次排序与操作 —— 完成

**理解口径（自定）**：物品详情「在库批次」「历史批次」两个分区内均按**实际到期日升序**（min(到期日, 开封到期日)，先临期先处理），同日按批次 id 字符串序稳定排列；历史批次无状态变更时间可展示，故与在库同口径。操作入口：在库批次 = 行内快捷操作（开封/用完/报废）+「更多」弹 actionSheet（编辑/移入回收站）；历史批次 = 点行弹同一 actionSheet。增删改入口统一走 zone 头「新增批次」与 actionSheet，不再新增入口。

**改动**：
- 新增 `utils/batch-display.js`：`compareBatchDisplay` / `sortBatchesForDisplay` 纯函数（不改入参、显式 id tie-break，替换页内散落排序）。
- `pages/item/item.js`：`decorateBatches` 改用统一函数。
- `pages/item/item.wxml`：在库分区新增口径说明行「按实际到期日升序：越早到期排越前，同日按录入先后。」；`app.wxss` 大字模式补录 `.data-note` 字号。

**证据**：`shots/05-batch-sort-note-light.png`、`06-…-dark.png`——实测给同一物品补 3 个乱序到期日批次（2027-01-15 / 2026-06-01 / 2026-12-03）后，列表呈 2026-06-01 → 2026-12-03 → 2027-01-15 → 2027-06-30（drive 日志 `logs/drive-run4.log` 的 `batch-sort-order` 记录 `sortedOk:true`）；行内操作与「更多」入口同图可见。排序函数单测在 `scripts/verify-v31-p3.js`。

## 4. 未登录导航 —— 完成

**理解口径**：未登录点击业务导航回落到统一登录引导是既定安全设计（降低未授权内容暴露），本轮不加跳转、只按 11-30 报告建议补「登录后能用什么」的说明，并把还在用纯文本提示的回收站并入统一引导。

**改动**：
- `components/wechat-login-panel/wxml/wxss`：新增说明行「登录后可使用：库存保质期提醒 · 用药计划与打卡 · 家人共享管理」（`.welcome-unlock`，浅色 #7d7066 / 深色令牌 `--welcome-unlock-ink: #b9aca1`，大字 28rpx），全部 10 处引用页一并生效。
- `pages/trash/*`：未登录态由 `card center-hint`「请先登录后查看」改为统一登录引导（注册组件 + `onWechatLogin` 回调 + 根节点 `viewport-page` 条件），登录后直接回到回收站内容。

**证据**：`shots/10-inventory-signedout-unlock-light.png`、`11-…-dark.png`（说明行两态可读）、`12-trash-signedout-unlock-light.png`（回收站未登录已是统一引导）。实测路径：`cloud.auth.signOut()` 正式退出 → reLaunch 库存 / 回收站（`logs/signedout-log.json`）。

## 5. 组件一致性 —— 完成（含要求的「哪两个页面不一致、统一成什么」清单）

**理解口径（自定）**：同类控件跨页面样式与行为一致；纯文案差异不算不一致，只收口「同一语义、两种样式」的真实分叉。

| # | 不一致的两个（组）页面 | 原状 | 统一为 |
| --- | --- | --- | --- |
| 1 | 回收站 / 我的（用 `#C4271E`） vs 过敏、物品详情、位置、用药（用 `#A32D2D`） | 危险操作确认弹窗按钮色两套值 | 全站唯一 `confirmColor: '#C4271E'`（= 浅色 `--color-red` 令牌值），静态自检断言全站单值 |
| 2 | 回收站的「彻底删除」（自创透明文字按钮 `.purge-button`） vs 物品详情的「报废」（`btn-danger` mini） | 同为危险批次操作、两种按钮样式 | 回收站改用 `.btn-danger`（mini），删除私有规则 |
| 3 | 回收站未登录（纯文本「请先登录后查看」） vs 其余 7 个未登录页（`wechat-login-panel`） | 未登录引导两种形态 | 并入统一登录引导（见第 4 项） |
| 4 | profile 的分享完成 toast（`icon:'none'`） vs 全站完成态 toast（`icon:'success'`） | 完成态图标混用 | 统一 success（见第 2 项） |

审计后**有意保留**的差异：页级空态用 `state-view` 插画、卡片内小节空态用 `center-hint`/`hint-sm`（信息层级不同）；扫码页未登录用轻提示（相机流内不适合整页引导），文案已是「登录后即可扫码录入」。

**证据**：`shots/08-trash-danger-buttons-light.png`、`09-…-dark.png`（恢复=ghost + 彻底删除=btn-danger mini，深色可读）；1/4 项由静态自检锁全站值。

## 验证

- `npm test`：全绿（含新增 `scripts/verify-v31-p3.js`：长名称 clamp 断言、toast 口径扫描、排序纯函数单测、未登录引导挂载核对、confirmColor 全站单值）。已加入 `package.json` 的 test 链。
- `git diff --check`：通过（仅 LF/CRLF 提示，无空白错误）。
- 模拟器：微信开发者工具 + miniprogram-automator（复用 `C:/Users/Cl/AppData/Local/Temp/mi-automator`），主题用 `getApp().setThemeMode()` 控制两态；抓图前已执行 `wx.getSavedFileList` + 逐个 `wx.removeSavedFile`（当轮列表为空，`logs/drive-run4.log` savefile-clean）。写入仅发生在测试云（隔离 AppID 绑定 `wbapp_aISK…`），生产库未动。
- 复现：`NODE_PATH=C:/Users/Cl/AppData/Local/Temp/mi-automator/node_modules node docs/evidence/2026-12-01-p3-supplements/harness/drive.js`（需先 `cli auto --project <测试副本> --auto-port 9420`；登录步骤因 callMethod 悬挂改为直接调 `getApp().loginWithWechat()`，见脚本注释），未登录部分跑 `harness/run-signedout.js`。

## 未验证项 / 缺口

1. 真机（iOS/Android）未测：toast 深色观感（原生组件跟随微信）、大字模式下两行截断的实际触控与阅读体验。
2. 模拟器系统外观固定，深色态由 `setThemeMode('dark')` 强制（与 P1 同一机制），未走系统外观切换路径。
3. 历史批次分区排序沿用同一函数，未单独造「历史批次跨年乱序」场景实测（单测覆盖比较函数）。
4. 「已发送」success 化后，分享文件场景仅静态自检 + 代码走读，未实拍 toast（需要真实文件分享交互）。
5. 回收站「彻底删除」在深色下的实拍仅覆盖批次行（物理删除未执行，避免破坏测试数据；按钮样式与恢复行同模板）。

## 回滚办法

全部改动未提交。最小回滚（在本工作区内）：

```sh
git checkout -- app.wxss package.json pages/inventory/inventory.wxss pages/item/item.js pages/item/item.wxml \
  pages/profile/profile.js pages/allergy/allergy.js pages/locations/locations.js pages/medication/medication.js \
  pages/trash/trash.js pages/trash/trash.json pages/trash/trash.wxml pages/trash/trash.wxss \
  components/wechat-login-panel/wechat-login-panel.wxml components/wechat-login-panel/wechat-login-panel.wxss
rm -f utils/batch-display.js scripts/verify-v31-p3.js
rm -rf docs/evidence/2026-12-01-p3-supplements
```

测试数据（测试云 household 3：长名称物品、4 个批次、回收站 1 条）不影响生产，如需清理可在测试环境手动删除。

## 改动文件清单

| 类型 | 文件 |
| --- | --- |
| 新增 | `utils/batch-display.js`、`scripts/verify-v31-p3.js`、`docs/evidence/2026-12-01-p3-supplements/` |
| 长名称 | `pages/inventory/inventory.wxss` |
| 状态反馈 | `pages/profile/profile.js` |
| 批次排序 | `pages/item/item.js`、`pages/item/item.wxml`、`app.wxss`（大字 `.data-note`） |
| 未登录导航 | `components/wechat-login-panel/wechat-login-panel.{wxml,wxss}`、`pages/trash/trash.{js,json,wxml}` |
| 组件一致性 | `pages/{allergy,item,locations,medication,profile}/*.js`（confirmColor）、`pages/trash/trash.{wxml,wxss}` |
| 测试 | `package.json`（npm test 追加 verify-v31-p3） |
