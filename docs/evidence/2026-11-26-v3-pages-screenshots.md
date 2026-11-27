# V3 各功能界面截图验收报告（2026-11-26）

> 结论：**13 个功能页面全部正常渲染，登录态生效、生产数据展示正确，无空白页、无报错页、无布局错位。**  
> 另有 1 个产品层发现（item-form 不支持编辑模式）、2 个非阻断观察（preload 警告、编辑器资源波浪线）。

## 1. 环境与方法

| 项    | 值                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------- |
| 工具   | 微信开发者工具 2.02.2600250 Stable（窗口 1819×1262 @ 336,111）                                            |
| 模拟器  | iPhone 13/13 Pro                                                                               |
| 后端   | 生产云应用 `wbapp_r53cbHLLmYxU6r3LT4wbA6`，AppID `wxe283d0c4444ada92`，`CLOUD_ENV='production'`       |
| 登录态  | Console 执行 `getApp().loginWithWechat()` 真实登录（`wx:ouZEF7...`，Bearer token 就位）                   |
| 导航方式 | 调试器 Console 粘贴执行 `wx.reLaunch` / `wx.navigateTo`（内容区 webview 拒绝合成点击，Console 输入行屏幕坐标 1436,1337） |
| 截图纪律 | 原图先落项目外 `mi-toolbox-prod-backup/shots-v3-pages/`，裁剪后一次性拷入项目，避免 `compileHotReLoad` 干扰           |

脚本留档：`mi-toolbox-prod-backup/shots-v3-pages/run-shots.sh`（14 页连续自动截图）。

## 2. 总览拼图

![14 页总览](shots-2026-11-26/contact-sheet.png)

## 3. 逐页清单

| #  | 页面         | 路由                               | 截图             | 状态       | 验收要点                                                                   |
| -- | ---------- | -------------------------------- | -------------- | -------- | ---------------------------------------------------------------------- |
| 1  | 首页         | `pages/home/home`                | home.png       | ✅        | 家庭名、概览 `4已过期/4需留意/2未临期`、漏服红条「今日 1 次记为漏服」、今日用药 `0/2`、临期列表 4 条带「需处理」chip |
| 2  | 库存         | `pages/inventory/inventory`      | inventory.png  | ✅        | 分类分组、过期/临期标签、库存计数正常                                                    |
| 3  | 物品详情       | `pages/item/item?id=<鸡蛋>`        | item.png       | ✅        | 保质期 2026-11-26、开封信息、红色「移入回收站」                                          |
| 4  | 录入物品（新增）   | `pages/item-form/item-form`      | itemform.png   | ✅        | 空表单占位齐全：名称/品类/单位/品牌/规格/条码/低库存提醒/开封后有效期，底部「保存物品与批次」                     |
| 5  | 录入物品（带 id） | `pages/item-form/item-form?id=X` | —              | ⚠️ 见发现 1 | 传入 id 被忽略，实际显示新增表单                                                     |
| 6  | 用药         | `pages/medication/medication`    | medication.png | ✅        | `已确认 0/2`、`1 项标记漏服`、08:00 场次红标、22:00「确认已服」按钮、计划卡片、历史计划 (2)、过敏档案/依从性入口  |
| 7  | 新建用药计划     | `pages/plan-form/plan-form`      | planform.png   | ✅        | 药品、服药人、服药时间、开始日期、漏服判断、过敏提示区、「保存计划」                                     |
| 8  | 依从性        | `pages/adherence/adherence`      | adherence.png  | ✅        | 本月概览、服药率、每日统计、漏服记录列表                                                   |
| 9  | 库存记录       | `pages/records/records`          | records.png    | ✅        | 本月概览（新增/移除）、操作记录时间线                                                    |
| 10 | 回收站        | `pages/trash/trash`              | trash.png      | ✅        | 空态插画「回收站为空」                                                            |
| 11 | 过敏档案       | `pages/allergy/allergy`          | allergy.png    | ✅        | 管理入口、药物过敏 0、空态                                                         |
| 12 | 位置管理       | `pages/locations/locations`      | locations.png  | ✅        | 新建位置、存量位置 0、空态插画                                                       |
| 13 | 我的         | `pages/profile/profile`          | profile.png    | ✅        | 登录用户、家庭管理（邀请码/成员 1 人）、导出备份、大字模式开关、退出登录                                 |
| 14 | 扫码录入       | `pages/scan/scan`                | scan.png       | ✅        | 取景界面 + 「手动录入」兜底按钮，无相机报错弹窗                                              |

## 4. 发现与观察

### 发现 1（产品层）：item-form 不支持编辑模式

`pages/item-form/item-form.js` 的 `onLoad` 只处理 `options.barcode`（第 52 行），**不读取 `options.id`**。带 id 打开时静默回退为新增表单（实测两张截图完全一致）。

- 若产品预期「从物品详情可编辑」，当前没有编辑入口，属于功能差距；
- 若设计上编辑走其他路径（如扫码回填 barcode），请在文档中明示。**建议列入 V3 选题确认。**

### 观察 2（非阻断）：Console 有 2 条 preload 黄色警告

`MiniProgramService.js` / `workbuddy-cloud-diagnostics.js` 被预加载但未及时使用（`127.0.0.1:15267` 本地服务路径）。属于工具链噪声，不影响功能，编译错误计数为 0。

### 观察 3（待确认）：编辑器静态检查资源波浪线

`pages/home/home.wxml` 第 40 行 `/assets/illustrations/v3/mascot/welcome.png` 在编辑器中有红色波浪线（疑似资源路径静态检查告警）。模拟器运行时首页渲染正常（吉祥物插画显示），未报运行时错误，建议核对文件确实存在即可。

### 观察 4（业务态，非缺陷）：今日用药 `0/2` 且 1 项标记漏服

08:00 场次已过未打卡，页面正确显示「标记漏服」红标；说明 pg_cron 每 5 分钟漏服翻转在生产正常生效。属真实业务状态，不是渲染问题。

### 隐私提示

`profile.png` 含家庭邀请码与用户标识，截图仅存于本地证据目录，请勿外发；如需对外分享请先打码。

## 5. 归档位置

- 裁剪图 + 总览拼图：`docs/evidence/shots-2026-11-26/`（15 个文件）
- 原始整窗截图与脚本：`D:/Code/Project/mi-toolbox-prod-backup/shots-v3-pages/`（项目外，不入库）
- 方法论：`C:/Users/Cl/.workbuddy/skills/agent-desktop/SKILL.md`「2026-11-25 实战」节
