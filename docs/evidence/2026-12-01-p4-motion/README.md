# V3.1 P4 · 依从性轻量动效 + 减少动效 + V3.1 终检清单

基线：P1 提交 `6dab0a0`；主工作区 `D:/Code/Project/mi-toolbox` 的 P2+P3 未提交改动未触碰。
本工作树改动：`pages/adherence/{adherence.js,adherence.wxml,adherence.wxss}`、`package.json`、`scripts/verify-medication.js`（沙箱补计时器）、新增 `scripts/verify-v31-p4.js` 与本文档/取证脚本。

## 一、动效改动与参数

| 元素 / 状态 | 属性 | 时长 | 实现位置 |
| --- | --- | --- | --- |
| 依从率圆环数值变化 | JS 步进 conic-gradient 百分比与数字文本（ease-out，8 步 / 30ms）；圆环整体 opacity 过渡 | 240ms | `pages/adherence/adherence.js:329` `applyRate()`、`adherence.wxss:39` |
| 范围 Tab 状态切换（本周/本月/近3月/全部） | opacity + transform | 180ms | `adherence.wxss:33` |
| 柱状图出现 | scaleY + opacity（`adherence-bar-in`） | 240ms | `adherence.wxss:99` |
| 漏服标记行出现 | opacity（`adherence-fade-in`） | 200ms | `adherence.wxss:123` |
| 关键帧属性约束 | 仅 `opacity` / `transform`，无 width/height/margin 等布局属性；均一次性、不循环、不阻塞交互 | — | `adherence.wxss:148` |

圆环渐变本身不可 CSS 过渡，采用 JS 数值步进（任务允许的“CSS 自定义属性步进”等价做法），每步只重绘圆环与数字文本，不动布局。首次加载、无数据、减少动效时直接切终态；页面卸载清理定时器。深浅两态共用同一套规则，`.theme-dark` 下无需额外动效样式。

## 二、减少动效查证与降级

### 查证方法（实测，非文献推断）

1. 测试副本的依从性页临时加入探针规则（**仅测试副本，未进交付代码**）：`.motion-probe { background:#ff0000 }`，`@media (prefers-reduced-motion: reduce) { .motion-probe { background:#00ff00 } }`。
2. 用 Python ctypes 调 `SystemParametersInfoW(SPI_GET/SETCLIENTAREAANIMATION)` 切换 Windows「显示动画」；Chromium WebView 将其映射为 `prefers-reduced-motion`。脚本：`harness/motion_toggle.py`。
3. 每次切换后 `reLaunch` 页面，用 miniprogram-automator 的 `Element.style()` 读取探针底色与真实动画计算样式，并截图采样。驱动：`harness/probe.js`；原始记录：`logs/probe-log.json`。
4. 尝试过 CDP `Emulation.setEmulatedMedia`，该 DevTools 自动化桥返回 `domain Emulation not supported`，已放弃；首次 SET 误传 BOOL 指针导致开关未生效，改为 `c_void_p(0/1)` 后复测成功（记录中 `verified` 字段可核对）。

### 查证结果

| 场景 | 探针底色 | 柱状图 animation-name | 圆环 transition-duration | 结论 |
| --- | --- | --- | --- | --- |
| 动画开启 · 浅色 | `rgb(255, 0, 0)` | `adherence-bar-in` | `0.24s` | 常规动效生效 |
| 动画关闭 · 浅色 | `rgb(0, 255, 0)` | `none` | `0s` | **WXSS 媒体查询在 WebView 生效**，动效被抑制 |
| 动画开启 · 深色 | `rgb(255, 0, 0)` | `adherence-bar-in` | `0.24s` | 深色态一致 |
| 动画关闭 · 深色 | `rgb(0, 255, 0)` | `none` | `0s` | 深色态媒体查询同样生效 |
| `mi_reduced_motion=true` · 浅/深 | `rgb(255, 0, 0)`（媒体查询未触发） | `none` | `0s` | JS 兜底生效，根节点含 `motion-off` |

补充证据：媒体查询关闭、仅开存储开关时，`applyRate(39→82)` 调用后立刻读取 `rateText` 即为 `82`（无中间帧），证明数值步进也被抑制。常规模式抽样为 `58@70ms → 76@140ms → 81@210ms → 82@280ms`。

**降级策略**：主路径沿用 P2 `custom-tab-bar/index.wxss` 的先例 `@media (prefers-reduced-motion: reduce)`，直接切终态；另保留 `mi_reduced_motion` storage 只读开关作为 WebView 不可靠时的兜底（`.motion-off` 类同样关闭全部动效并跳过步进）。该开关无 App 内 UI 入口，需外部设置；实测媒体查询有效，正常路径不依赖它。

### 降级证据截图

| 场景 | 截图 |
| --- | --- |
| 常规动效（浅色） | `shots/01-motion-normal-light.png` |
| 圆环步进终态（浅色） | `shots/02-rate-final-light.png` |
| 媒体查询减少动效（浅色，探针绿） | `shots/03-reduced-motion-media-light.png` |
| 存储开关减少动效（浅色） | `shots/04-reduced-motion-storage-light.png` |
| 常规动效（深色） | `shots/05-motion-normal-dark.png` |
| 媒体查询减少动效（深色，探针绿） | `shots/06-reduced-motion-media-dark.png` |
| 存储开关减少动效（深色） | `shots/07-reduced-motion-storage-dark.png` |

注：`01/03/05/06` 右上角红/绿小方块是测试副本探针，交付代码不含该元素。

## 三、各阶段前后对照截图汇总表（路径索引，不重复截图）

| 阶段 | 前 / 基线 | 后 / 证据目录 | 说明 |
| --- | --- | --- | --- |
| 深色基线 | `docs/evidence/2026-11-30-ui/allergy.jpg` | `docs/evidence/2026-12-01-dark-state-action/` | 修复前 → 深色态动作复核 |
| P1 三态主题 | `2026-12-01-dark-state-action/` | `docs/evidence/2026-12-01-theme-modes/` | 跟随系统/浅色/深色三态实测 |
| P1 依从性 | — | `docs/evidence/v31-adherence/` | 高/中/低/无数据四态 |
| P2 tabbar 毛玻璃 | `2026-12-01-theme-modes/` | `docs/evidence/2026-12-01-tab-glass/` | 浅/深两态材质与降级 |
| P3 补充 | — | `docs/evidence/2026-12-01-p3-supplements/` | 五件补充项 |
| P4 动效 | `v31-adherence/`、`2026-12-01-tab-glass/` | `docs/evidence/2026-12-01-p4-motion/` | 本轮动效、减少动效、机型边界 |
| **已作废** | — | `docs/evidence/2026-12-01-tabbar-glass/` | 中间态，勿引用 |

（相对路径均以仓库根目录为基准。）

## 四、实跑测试汇总

完整输出：`docs/evidence/2026-12-01-p4-motion/logs/npm-test-worktree.txt`（`npm test` 退出码 0）。

| 脚本 | 一句话结论 |
| --- | --- |
| `verify-static.js` | PASS 146 / FAIL 0，静态资源与结构检查全通过。 |
| `verify-product-assets.js` | PASS 17 个产品素材，别名/分类回退与 PNG 载荷校验通过。 |
| `verify-v3-session.js` | 会话去重、瞬态刷新、重试、账号切换与退出登录全部通过。 |
| `verify-inventory.js` | 库存回归通过：家庭加载、过期响应、入口、开封日期、混合单位、批次原子录入等。 |
| `verify-medication.js` | PASS 6 / FAIL 0，覆盖过敏匹配、用药、方案保存、本地排程、图表与依从性。 |
| `verify-v3-home-profile.js` | 首页风险排序、批次统计与会话错误保留重试状态均通过。 |
| `verify-theme.js` | 三态解析/持久化/系统事件、13 页根节点与深色作用域挂载通过。 |
| `verify-v31-p4.js`（新增） | PASS：时长 180/240/200ms + 步进 240ms，关键帧仅合成层属性，减少动效双保险。 |

`git diff --check` 退出码 0（无空白错误）。测试副本按主工作区合并态构建，AppID `wx4703afcc8d89627f`，`utils/cloud.js` 与 `miniprogram_npm` 取自 test-env；DevTools `cli auto --auto-port 9445` 打开并核对 AppID。副本仅用于模拟器取证，未写入云库。

## 五、机型边界（两档 × 四 Tab）

| 档位 | 模拟器型号 | 尺寸 / DPR | home | inventory | medication | profile | 布局结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 小屏 | SE375（自定义） | 375×667 / 2 | `shots/device-375-home.png` | `shots/device-375-inventory.png` | `shots/device-375-medication.png` | `shots/device-375-profile.png` | 四 Tab 均无横向溢出、文字不裁切、底部 5 槽 tab bar 完整；home 保持登录态展示 |
| 大屏 | iPhone 12/13 (Pro) | 390×844 / 3 | `shots/device-390-home.png` | `shots/device-390-inventory.png` | `shots/device-390-medication.png` | `shots/device-390-profile.png` | 同上，布局无破损 |

取证方式：`harness/device-boundary.js`，逐 Tab `switchTab` + 注入展示数据（只读，不查云库）后截图；`logs/device-375.json`、`logs/device-390.json` 记录真实 `screenWidth`。抓图前均执行 `wx.getSavedFileList` + 逐个 `wx.removeSavedFile`。

## 六、存储 / 云接口影响

| 项 | 变化 | 迁移 / 兼容结论 |
| --- | --- | --- |
| `mi_theme_mode_v1` | P1 既有，本轮只读复用（`theme.applyPage`） | 无变化 |
| `mi_tabbar_force_solid` | P2 既有，本轮未触碰 | 无变化 |
| `mi_reduced_motion`（本轮新增） | 依从性页只读；`true/'true'/1/'1'` 时启用 `.motion-off` 并跳过步进 | App 不写入；缺省即关闭兜底，旧版本无该键时行为不变，无需迁移 |
| 云接口 | 无新增/修改；依从性页仍为原有只读查询（members / medication_plans / medication_doses / items） | 无云端 schema、权限或数据迁移；测试未碰生产库 |
| 测试副本 | AppID、cloud.js、miniprogram_npm 替换为测试配置 | 仅测试用，不进入交付代码 |

## 七、回滚交付（整包回滚步骤）

按提交 `6dab0a0`（P1）+ 主工作区 23 项未提交清单逐类退回，**以下为操作说明，未执行**：

| 类别 | 项目 | 退回方式 |
| --- | --- | --- |
| P1 基线 | 提交 `6dab0a0` 及其 13 页主题改动 | 保留则不动；连 P1 一起退：在**主工作区**执行 `git reset --hard 7463301`（会同时清掉 P2/P3/P4，破坏性操作需先备份） |
| P4 本轮（工作树） | `pages/adherence/adherence.js`、`adherence.wxml`、`adherence.wxss`、`package.json`、`scripts/verify-medication.js` | `git checkout 6dab0a0 -- <上述路径>` |
| P4 本轮（新增） | `scripts/verify-v31-p4.js`、`docs/evidence/2026-12-01-p4-motion/` | 直接删除（`rm -rf`），不影响其余页面 |
| P2/P3 已跟踪改动（主工作区 18 项） | `app.wxss`；`components/wechat-login-panel/{wxml,wxss}`；`custom-tab-bar/{index.js,index.wxml,index.wxss}`；`package.json`；`pages/{allergy/allergy.js,inventory/inventory.wxss,item/item.js,item/item.wxml,locations/locations.js,medication/medication.js,profile/profile.js,trash/trash.js,trash/trash.json,trash/trash.wxml,trash/trash.wxss}` | `git checkout -- <上述路径>`（先确认无其他未提交工作需要保留） |
| P2/P3 未跟踪（主工作区 5 项） | `docs/evidence/2026-12-01-p3-supplements/`、`docs/evidence/2026-12-01-tab-glass/`、`scripts/verify-tab-material.js`、`scripts/verify-v31-p3.js`、`utils/batch-display.js` | 逐个删除；`2026-12-01-tabbar-glass/` 为已作废中间态，一并勿引用 |
| 测试副本 | `C:/Users/Cl/AppData/Local/Temp/mi-p4-e2e` | 整目录删除即可；与本工作树/主工作区无共享状态 |

合并提示：主工作区 `package.json` 的 test 链当前为 P1+P2+P3 八项；合并 P4 时需在末尾追加 `&& node scripts/verify-v31-p4.js`，并一并带上 `scripts/verify-medication.js` 的沙箱计时器补丁，否则 `npm test` 会在依从性用例上报 `setInterval is not defined`。

## 八、未验证项（照实列）

- 真机（iOS WKWebView / Android WebView）未实测；减少动效仅在 Windows 版微信开发者工具的 Chromium WebView 中验证。
- 截图均为模拟器内注入展示数据，未使用云后端真实打卡/漏服记录；云接口只读未改动，但不等于真实数据回归。
- 动效中间态以数值抽样 + 计算样式证明，未做逐帧录像；`rate-ring` 的 opacity 过渡为探针/一致性保留项，主要视觉变化来自 JS 步进。
- `mi_reduced_motion` 无 App 内开关 UI；若后续真机发现媒体查询不可靠，需要自行决定是否补设置项。
- 主工作区未改动、P4 未合并进主工作区；合并态通过 `mi-p4-e2e` 测试副本覆盖，未在主工作区实跑合并后的 `npm test`。
- 自定义小屏机型为 375×667 / DPR2（等价于 iPhone SE 档），非官方 iPhone SE 预设；大屏为官方 iPhone 12/13 (Pro) 预设。
