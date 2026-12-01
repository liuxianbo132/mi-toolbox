# 小咪 V3.1 P2 · 底部导航毛玻璃 + 可靠降级 交付证据

隔离工作区：`D:/Code/Orca/workplaces/mi-toolbox/sardine`（worktree，基线 `6dab0a0` V3.1 dark baseline and three-state theme，未 commit / 未 push）。
主工作区 `D:/Code/Project/mi-toolbox` 全程只读（仅读取 `miniprogram_npm` 构建产物），未改动。
`D:/Code/Project/mi-toolbox-test-env` 未改动（仅作为 prepare-v3-test-build 的校验基准传入）。
`docs/evidence/2026-12-01-tabbar-glass/` 是并行手改期间的中间态取证，**已作废**，正式证据以本目录为准。

## 1. 实现要点

能力检测链（`custom-tab-bar/index.js`），任何一步不确定都保持保守降级：

1. **storage 强制开关** `mi_tabbar_force_solid=1` → 永远实底（降级模拟入口，`tabBar.setForcedSolid(true/false)` 可在运行时切换）。
2. **`CSS.supports('backdrop-filter','blur(2px)')`**（含 `-webkit-` 前缀）：逻辑层带 CSS 命名空间的运行时直接判定。
3. **视图层探针**：WXML 内 1px 隐藏节点 `.tab-probe`，底色被 `@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` 从黑翻成白；`createSelectorQuery().fields({computedStyle:['backgroundColor']})` 读取，白 = 渲染层支持。查询异常/返回不全/800ms 超时一律按不支持处理。
4. 初始 data 就是 `solid`：检测完成前 tab 永远可读，不会闪全透明。

WXSS 结构（`custom-tab-bar/index.wxss`）：

- 默认 `.tab-material` = `--tab-material-92` **半透明实底**（浅 `rgba(255,253,248,.92)` / 深 `rgba(36,33,29,.94)`），这是降级底色，不是全透明。
- 毛玻璃必须**双重门控**：`@supports (backdrop-filter…)` 且 JS 挂了 `.tab-blur`（`data.material`），才换成 `--tab-material-glass`（0.85）+ `blur(18px)`。JS 误判时 CSS 兜底。
- `.tab-solid` 与自然降级路径同款样式（半透明实底、无 blur），保证模拟开关模拟的就是真实降级。
- `prefers-reduced-transparency / prefers-contrast` 下两分支都回到不透明 `--tab-material`。
- 图标对比度（素材不变，只用 filter）：浅色灰图标 `brightness(.62)`、深色 `brightness(1.7)`、深色选中 `2.5`（原 #8E8E93 图标在浅色素材上只有 3.21:1）。
- 扫码按钮浅色渐变最浅端 `#52854c→#4d7f47`（白字 4.36:1 → 4.73:1）；深色渐变保持 `#47764b`（5.30:1）。

页面内容与 tab 的关系未改动：`.tab-page` 底部 padding 90px（+safe-area），玻璃/实底两种材质下内容都从 tab 下穿过。

## 2. 改动文件清单

| 文件 | 改动 |
| --- | --- |
| `custom-tab-bar/index.js` | 能力检测链（storage 开关 / CSS.supports / 视图层探针 + 超时），`material/materialReason` 数据、`setForcedSolid` 模拟入口 |
| `custom-tab-bar/index.wxml` | 根节点挂 `tab-{{material}}`、新增 `.tab-probe` 探针节点 |
| `custom-tab-bar/index.wxss` | 材质令牌重构（92 实底 / 85 玻璃）、blur 双重门控、探针样式、图标 filter、扫码渐变微调 |
| `scripts/verify-tab-material.js` | 新增：检测链 9 组场景 + 结构断言 + 13 组最差对比度（进 `npm test`） |
| `package.json` | `npm test` 追加 `verify-tab-material.js` |
| `docs/evidence/2026-12-01-tab-glass/` | 本目录（harness、shots、logs） |

未新增/修改任何图片素材；`app.json`、`theme.json`、页面文件均未动。

## 3. 验收截图（29 张，`shots/`）

模拟器：微信开发者工具（iPhone 视图，SDK 3.18.0），临时副本 AppID `wx4703afcc8d89627f`。
抓图前已执行 `wx.getSavedFileList` + 逐个 `wx.removeSavedFile`（结果 `before: 0`，见 `logs/scenario-log.json` 首条）。
每条记录含页面路径、主题模式、解析主题、tab 材质（`material`）与判定来源（`materialReason`）+ 四点像素抽样。

| 组 | 截图 | 场景 | material |
| --- | --- | --- | --- |
| 跟随系统（系统浅色） | 01–04 | 首页/库存/用药/我的 | blur / probe |
| 强制浅色 | 05–08 | 四 Tab | blur / probe |
| 强制深色 | 09–12 | 四 Tab | blur / probe |
| 内容穿过（深色玻璃） | 13/14 | 长列表顶部/滚到底 | blur / probe |
| 内容穿过（深色玻璃） | 15 | 空态（无库存） | blur / probe |
| 弹层 | 16 | 库存筛选弹层（tab 按现有设计隐藏，`overlayHidden`） | blur / probe |
| 弹层 | 26 | 扫码 ActionSheet（原生弹层压暗全屏，tab 仍在渲染树中；原生面板本身不在模拟器截图层内） | blur / probe |
| 降级模拟 solid | 18–22 | 深色/浅色 × 首页/库存 | solid / forced |
| 降级模拟 solid | 23/24 | 深色长列表滚到底 / 空态 | solid / forced |
| 可逆性 | 25 | 关闭开关恢复自动检测 | blur / probe |
| 玻璃 vs 实底对照 | 28/29、30/31 | 深色/浅色滚动中途，卡片直接压在 tab 下 | blur ↔ solid |

17 号为空号（原生 ActionSheet 首次抓图由 resume 脚本补拍为 26）。

像素抽样结论（`logs/scenario-log.json` 全量）：

- 同一滚动位置玻璃 vs 实底像素不同（28 `tabMid #3a533a` vs 29 `#344c35`；30 `#cfe0ca` vs 31 `#d6e5d1`）→ 玻璃确实透出模糊内容，实底为均匀底色。
- 长列表顶部 vs 滚到底（13 `tabMat #27231d` vs 14 `#221f1c`）→ 玻璃材质随背景内容变化，降级态（23/24）同位置 `#23201c` 恒定。
- 无白帧/无全透明帧；gutter 点位确认内容从 tab 两侧与下方穿过。

## 4. 对比度（≥4.5:1）

静态最差情形计算（`node scripts/verify-tab-material.js`，完整输出 `logs/contrast.txt`）：玻璃/实底分别压在**纯黑**（浅色）与**纯白**（深色）内容上：

| 组合 | 玻璃 | 实底 |
| --- | --- | --- |
| 浅色 文字 #5e5652 | 5.00:1 | 5.92:1 |
| 浅色 图标 brightness(.62) | 4.94:1 | 5.85:1 |
| 浅色 选中 #307041 / #e2eddb | 4.94:1（实底芯片，两态相同） | |
| 浅色 扫码白字 | 4.73:1 | |
| 深色 文字 #d6c9be | 6.16:1 | 8.33:1 |
| 深色 图标 brightness(1.7) | 8.89:1 | 12.02:1 |
| 深色 选中 文字 6.31:1 / 图标 9.52:1 | 实底芯片，两态相同 | |
| 深色 扫码白字 | 5.30:1 | |

截图实拍像素（深色玻璃，列表卡片压在 tab 下）：`tabMat #24211d`，与令牌最差计算一致。

## 5. 降级模拟方式与证据

- 运行时：automator 调 `getCurrentPages()[…].getTabBar().setForcedSolid(true/false)`（写 storage `mi_tabbar_force_solid` 并立即重判定），记录 18–25、29、31 的 `materialReason=forced`。
- 也可手动：DevTools Storage 面板写 `mi_tabbar_force_solid = '1'` 后重进小程序。
- 恢复：`setForcedSolid(false)` 或删除该 storage 键；记录 25 验证恢复后回到 `blur / probe`，可逆。

判定来源实测：DevTools 逻辑层没有 `CSS.supports`，全部走**视图层探针**（`materialReason=probe`）→ 命中第 3 级检测；iOS/Android 真机同理由探针判定，超时/异常自动落实底。

## 6. 命令结果

| 命令 | 结果 | 日志 |
| --- | --- | --- |
| `npm test` | 退出码 0，全部 PASS（含新增 `verify-tab-material.js` 9 组场景 + 13 组对比度） | `logs/npm-test.log` |
| `git diff --check` | 退出码 0，无输出 | `logs/git-diff-check.log` |
| `git diff --stat` / `git status --short` | 4 个文件修改 + 2 个新增（证据目录、验证脚本） | `logs/git-status.log` |
| `node scripts/verify-tab-material.js` | PASS | `logs/contrast.txt` |

## 7. 未验证项

1. 真机（iOS/Android）实测：探针在真机 WebView 的行为、`backdrop-filter` 真实渲染与性能（iOS WKWebView 需 `-webkit-` 前缀，已带）、低端 Android XWeb 不支持时是否正确落 0.85→0.92 实底。
2. 真机安全区（`env(safe-area-inset-bottom)`）下的材质高度。
3. 模拟器系统外观无法程序化切换：跟随系统仅覆盖"系统浅色"；`system=dark` 分支是开发者工具残留的系统深色状态下实测的（记录 19/20 为系统深色 + 强制浅色，真实 `onThemeChange` 链路 P1 已验证）。
4. 原生 ActionSheet 本体不在模拟器截图层内（26 号只可见全屏压暗），原生弹层与 tab 的层叠关系建议真机复核。
5. 大字模式（largeText）下 tab 布局未单独重拍（本次未改字号逻辑）。

## 8. 回滚办法

全部改动未提交，最小回滚：

```sh
git checkout -- custom-tab-bar package.json
rm scripts/verify-tab-material.js
rm -rf docs/evidence/2026-12-01-tab-glass
# miniprogram_npm/ 为 .gitignore 内的构建产物副本，可留可删（开发者工具“构建 npm”可重生成）
```

`docs/evidence/2026-12-01-tabbar-glass/` 为作废的中间态取证，与本功能回滚无关，可一并删除。

## 9. 复现方式

```sh
# 1) 静态自检
npm test

# 2) 模拟器实测（需本机微信开发者工具已登录）
cp -r D:/Code/Project/mi-toolbox/miniprogram_npm ./miniprogram_npm   # 如无构建产物
node scripts/prepare-v3-test-build.mjs D:/Code/Project/mi-toolbox-test-env   # 生成临时副本（隔离 AppID）
D:/微信web开发者工具/cli.bat auto --project <临时副本> --auto-port 9421
NODE_PATH=<miniprogram-automator 与 pngjs 的 node_modules> node docs/evidence/2026-12-01-tab-glass/harness/drive.js
# 中断后续拍：drive-resume.js（续写 scenario-log）、drive-actionsheet.js、drive-midscroll.js
```

本轮使用的临时副本：`C:/Users/Cl/AppData/Local/Temp/mi-toolbox-v3-test-DNynG8`（构建产物，可随时删除重建）。
