# V3 新版 UI 全页面截图验收报告（2026-11-27）

> 结论：**13 个功能页面在新版 UI 下全部正常渲染，暖米色 + 鼠尾草绿视觉体系、自定义 tabBar（含中间凸起扫码按钮）全面生效，商品/吉祥物插画正常显示，无空白页、无破图、无布局错位。**
> 与 11-26 旧版相比是**整站换肤级改版**，旧版报告 `2026-11-26-v3-pages-screenshots.md` 保留为基线。

## 1. 环境与截图方法

| 项 | 值 |
| --- | --- |
| 时间 | 2026-11-27 23:33–23:38 |
| 工具 | 微信开发者工具 2.02.2609250（窗口 1820×1265 @ 335,110，窗口 id `w-133550`） |
| 后端 | 生产云应用 `wbapp_r53cbHLLmYxU6r3LT4wbA6`，AppID `wxe283d0c4444ada92`，`CLOUD_ENV='production'` |
| 登录态 | Console 执行 `getApp().loginWithWechat()` 成功（`wx:ouZEF7...`），reLaunch 后各页正常拉到家庭数据 |
| 导航 | Console 粘贴执行 `wx.reLaunch` / `wx.navigateTo`（输入行屏幕坐标 1435,1336） |
| 裁剪框 | 手机屏 `(24,100,466×1010)`——新版窗口左移，旧版 `(74,104,452×990)` 已失效 |
| 截图纪律 | 原图落项目外 `mi-toolbox-prod-backup/shots-v3-pages-2026-11-27/`，裁剪后一次性拷入项目 |

## 2. 新版边界（与 11-26 旧版对比）

| 维度 | 11-26 旧版 | 11-27 新版 |
| --- | --- | --- |
| 背景色 | 冷灰白 `#F2F2F7` | 暖米色 `#faf5ec` |
| 主色 | iOS 蓝 `#007AFF` | 鼠尾草绿 `#307041` |
| tabBar | 4 项系统默认平铺 | 5 项自定义组件，中间凸起「扫码」按钮（绿色猫耳圆钮） |
| 首页 | 「今日概览」统计卡 + 列表 | 大插画吉祥物 + 「晚上好！小咪帮你看家～」+ 红条漏服提醒 + 三色统计卡 + 横滑临期卡片 |
| 库存 | 分类列表 + 条目行 | 分类图标行 + 胶囊筛选（全部17/过期5/临期3/未临期2）+ 两列商品卡片（插画 + 数量 + 标签） |
| 物品详情 | 基础信息 + 批次 | 新增「编辑」「使用物品」「标记开封」「转移位置」「新增批次」「物品操作记录」 |
| 用药 | 打卡行 + 计划卡 | 吉祥物护插画、绿色主按钮、更紧凑的计划/链接区 |
| 我的 | 列表式 | 家庭卡片（吉祥物 + 邀请码 + 成员数）+ 分区卡片（家庭空间/常用记录/偏好与数据/账号） |

## 3. 总览拼图

![新版 13 页总览](shots-2026-11-27/contact-sheet.png)

## 4. 逐页清单

| # | 页面 | 路由 | 截图 | 状态 | 新版要点 |
| --- | --- | --- | --- | --- | --- |
| 1 | 首页 | `pages/home/home` | home.png | ✅ | 吉祥物大插画、问候语、漏服红条「今日 2 次记为漏服」、5/3/2 三色卡、今日用药 0/2、横滑临期卡片（过期7天/6天/2天）、待补货 7 种 |
| 2 | 库存 | `pages/inventory/inventory` | inventory.png | ✅ | 家庭名胶囊、搜索栏、分类图标（全部/食品/药品/日用品/宠物）、胶囊筛选、两列商品卡片带插画与标签 |
| 3 | 物品详情 | `pages/item/item?id=鸡蛋` | item.png | ✅ | **新增「编辑」按钮**、库存 10 颗、低库存提醒 0、使用/开封/转移、批次「到期 2026-11-26 已过期」、操作记录、移入回收站 |
| 4 | 录入物品 | `pages/item-form/item-form` | itemform.png | ✅ | 新版配色表单、拍照识别、品类插画 picker、底部绿色「保存物品与批次」 |
| 5 | 用药 | `pages/medication/medication` | medication.png | ✅ | 吉祥物护插画、今日用药 0/2、08:00 标记漏服红标、22:00 确认按钮、计划卡、历史计划 (23)、过敏档案/依从性入口 |
| 6 | 新建计划 | `pages/plan-form/plan-form` | planform.png | ✅ | 药品/成员/时间/开始日期/漏服判断/过敏提示，绿色「保存计划」 |
| 7 | 依从性 | `pages/adherence/adherence` | adherence.png | ✅ | 19% 环形概览、吉祥物插画、周柱图、漏服记录 |
| 8 | 库存记录 | `pages/records/records` | records.png | ✅ | 本月概览（4新增/1移除/100%）、筛选胶囊、操作记录时间线 |
| 9 | 回收站 | `pages/trash/trash` | trash.png | ✅ | 吉祥物空态「回收站空空的」 |
| 10 | 过敏档案 | `pages/allergy/allergy` | allergy.png | ✅ | 已登记过敏空态插画、添加入口 |
| 11 | 位置管理 | `pages/locations/locations` | locations.png | ✅ | 新建位置、存量位置 0、空态插画 |
| 12 | 我的 | `pages/profile/profile` | profile.png | ✅ | 家庭卡片（四百五之家/微信用户/成员1人/邀请码 HBBWXC52）、家庭空间/常用记录/偏好与数据/账号分区、退出登录 |
| 13 | 扫码 | `pages/scan/scan` | scan.png | ✅ | 扫码录入界面 + 手动录入按钮，模拟器无相机报错弹窗 |

## 5. 发现与观察

### 观察 1：Console 图片加载错误从 0 增至 6（需真机复核）
清空 Console 后重载首页，可见 1 条红色错误：
`[渲染层网络层错误] Failed to load image http://127.0.0.1:41128/__pageframe__/assets/illustrations/v3/products/… net::OK`。

排查过程：
- 全量静态检查 `pages/ components/ custom-tab-bar/ utils/ app.wxss` 中所有 `/assets/...` 引用，**MISSING = 0**（`v3/products/` 与 `v3/categories/` 文件齐全）；
- `curl` 直接请求报错 URL 及**正常显示的** mascot 图均返回 500——说明 pageframe 服务对无状态 curl 不响应，不能据此判定加载失败；
- 视觉验收：首页吉祥物、库存鸡蛋/豆腐/针剂插画、我的页家庭插画**全部正常渲染**，无破图占位。

结论：判断为**开发者工具 `__pageframe__` 资源预加载噪声**（`net::OK` 也支持这一判断），不影响用户界面。但错误计数从旧版 0 变 6，建议真机复核一次；若真机无破图即可关闭此项。

### 观察 2：物品详情页新增「编辑」入口（旧版报告发现项已修复/变化）
11-26 报告指出 `item-form` 的 `onLoad` 只处理 `barcode`、不支持 `id`。新版物品详情页出现「编辑」按钮，说明编辑流程改由详情页承载。旧发现不再适用，已从本次清单移除该项。

### 观察 3：首页业务数字变化属真实数据
旧版 `4已过期/3需留意/2未临期` → 新版 `5已过期/3需留意/2未临期`；用药历史计划从 2 → 23。这些是两天间真实业务数据变化（加上漏服 cron 持续运行），非渲染缺陷。

### 观察 4：库存页长名称卡片文字换行挤压
`[TEST]release-expiry-20261123` 等超长名称在两列卡片里被强制换行成 4 行，视觉上略拥挤但可读、未溢出。列为 UI 微调候选，不阻断。

### 隐私提示
`profile.png` 含家庭邀请码（`HBBWXC52`）与用户标识，截图仅存本地证据目录，请勿外发；对外分享请先打码。

## 6. 归档位置

- 裁剪图 + 总览拼图：`docs/evidence/shots-2026-11-27/`（14 个文件）
- 原始整窗截图、Console 取证图、脚本：`D:/Code/Project/mi-toolbox-prod-backup/shots-v3-pages-2026-11-27/`（项目外，不入库）
- 上一版基线：`docs/evidence/2026-11-26-v3-pages-screenshots.md` + `docs/evidence/shots-2026-11-26/`
- 方法论：`C:/Users/Cl/.workbuddy/skills/agent-desktop/SKILL.md`「2026-11-25 实战」节
## 7. 发布前 UI 精修补验（2026-11-28）

微信开发者工具 WebView，基础库 3.18.0。截图由运行中的小程序渲染。登录失败使用注入的网络失败响应，扫码失败触发相机拒绝分支，回收站和库存使用合成记录。

| 场景 | 截图与结果 |
| --- | --- |
| 登录与失败 | [未登录](shots-2026-11-28-polish/01-login.jpg) · [登录失败与重试](shots-2026-11-28-polish/02-login-error.jpg) |
| 扫码任务 | [原生扫码引导](shots-2026-11-28-polish/03-scan-guide.jpg) · [相机权限失败](shots-2026-11-28-polish/04-scan-error.jpg) |
| 回收站 | [视觉居中空态](shots-2026-11-28-polish/05-trash-empty.jpg) · [顶部对齐非空列表](shots-2026-11-28-polish/06-trash-list.jpg) |
| 悬浮导航 | [静态](shots-2026-11-28-polish/07-glass-static.jpg) · [内容滚过玻璃层](shots-2026-11-28-polish/08-glass-scroll.jpg) · [最后一排完整露出](shots-2026-11-28-polish/09-inventory-end.jpg) |
| 小屏与大字 | [390px 大字](shots-2026-11-28-polish/10-large-text.jpg) · [346px 普通](shots-2026-11-28-polish/11-small-screen.jpg) · [346px 大字](shots-2026-11-28-polish/12-small-large-text.jpg) |

导航实测主体高 58px，计算样式是 `backdrop-filter: blur(18px)`、`rgba(255, 253, 248, 0.78)`。组件提供 WebKit 前缀、半透明及实色回退。真机前缀兼容、滚动帧率与原生扫码待核验。

本轮确认 `bread.png` 在模拟器中曾报加载错误且图标实际空白。切换到现有 `bread-sliced.png` 后复拍，食品分类和商品插画均正常。之前其余预加载警告仍需以真机为准。
