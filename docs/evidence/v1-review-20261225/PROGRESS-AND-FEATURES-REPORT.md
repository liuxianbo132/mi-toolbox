# 小咪掌家记 V1.0｜最新项目进展与全界面功能报告

**报告日期：** 2026-12-25  
**分支与最新提交：** `feat/backend-migration` / `f80c737`（前一提交 `5a25cc8`）  
**当前结论：** **隔离测试版与演示预览版均已就绪**，已完成 5 轮 Codex 独立只读审查、Docker 隔离库实证及全部确定性代码修复；**正式全量发布前**仍需完成：已登录态 56 张新版实图重拍、隔离库正式应用 SQL 修复并实测、以及真机读屏/弱网/恢复演练。

---

## 一、最新项目进展总览（截至 2026-12-25）

| 维度 | 当前状态 | 关键成果与证据 |
| :--- | :--- | :--- |
| **业务代码提交** | **已完成（未 push）** | `5a25cc8`（三态关怀模式、对比度升级、多任务弱网队列、订阅/日历修复、`sql/23` 草案）+ `f80c737`（`sql/21` `owner` 角色修复、`sql/23` `text` 身份类型、关怀登录按钮高对比度、`pendingCheckCount` 独立展示、`sql/migrations.json` 24/24 登记） |
| **本地完整预览项目** | **已就绪** | `.preview/latest`（已加入 `.gitignore`，不再污染 `D:\Code\`）；内置纯内存示范家庭「小咪示范家」，点编译即可进入全部 14 个已登录页面体验 |
| **旧预览目录清理** | **已完成 3/4** | `mi-care-preview`、`mi-lan-preview-v101`、`mi-unbind-verify-20261223` 已安全归档至 `D:\Code\Archive\mi-old-previews-20261224\`；`mi-toolbox-dev` 因被进程占用暂留原处 |
| **自动化验证** | **全绿** | `npm run verify`（10/10 前端测试、`server` `tsc` 构建、14 路由/7 组件/286 事件绑定、50/50 家庭接线、47/47 CSV 自测、6/6 加密往返）+ `verify-56-matrix.js`（**15/15** 组关怀对比度 ≥ `7:1`） |
| **Docker 隔离库实证** | **已通过** | `mi-wechat-devtools-db-1` 实测 `members.role` 为 `owner: 3 / admin: 0`（证实 `sql/21` 角色漏洞）；`sql/23` 事务干跑 `SQL23_DRYRUN_OK`（已 `ROLLBACK`，零生产影响） |
| **Codex 独立审查** | **已完成 5 轮** | 最新 R5（`MI-V1-R5-20261224-01`）：`CHANGES_REQUIRED`（8 P0 / 6 P1 / 3 P2）；已修掉 `sql/23` 未登记迁移等确定性阻断，剩余重点为规格/剂量/单位列、`missed→taken` 完整联调、过敏七态及导出权限分级 |
| **ImperialDesk 工作台 MVP** | **代码已落盘（未提交）** | 位于 `agent-engine/`，5/5 隔离闭环测试通过；Web 控制台（`127.0.0.1:4170`）此前因窗口关闭退出，需补无窗口守护保活 |

---

## 二、本轮 4 种主题模式实拍（2026-12-24 · 未登录欢迎页 + 底栏）

> **诚实说明：** 本次 `2026-12-25` 重新调用 `cli.bat auto --project .preview\latest --auto-port 9420` 后，端口未持续保持 WebSocket 监听，因此**未新增虚构截图**。以下 4 张为 `2026-12-24` 实拍的未登录欢迎页渲染（用于验证浅/深色与关怀模式基础视觉）。

| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![浅色标准](../v1-review-20261224/screenshots-56/light-standard/light-standard__home.png) | ![深色标准](../v1-review-20261224/screenshots-56/dark-standard/dark-standard__home.png) | ![浅色关怀](../v1-review-20261224/screenshots-56/light-care/light-care__home.png) | ![深色关怀](../v1-review-20261224/screenshots-56/dark-care/dark-care__home.png) |

---

## 三、全部 14 个业务页面与核心功能截图（既有 `v3-final-review` 真实基线）

> **诚实说明：** 以下 26 张图来自仓库既有实拍基线 `docs/evidence/v3-final-review/screenshots/`，完整覆盖全部 14 个页面及异常/大字/小屏态；**不包含** `5a25cc8` / `f80c737` 之后的新文案与三态关怀界面的重拍实图。

### 1. 登录、未入家与首页看板
| 登录页 | 登录失败 | 未入家引导 | 首页看板 |
| :---: | :---: | :---: | :---: |
| ![登录页](../v3-final-review/screenshots/28-current-login.png) | ![登录失败](../v3-final-review/screenshots/28-02-login-error.png) | ![未入家](../v3-final-review/screenshots/28-rc-home-no-household.png) | ![首页](../v3-final-review/screenshots/27-home.png) |

### 2. 库存、物品详情、录入与存放位置
| 库存列表 | 库存底部 | 物品详情 | 物品编辑 |
| :---: | :---: | :---: | :---: |
| ![库存](../v3-final-review/screenshots/27-inventory.png) | ![库存底部](../v3-final-review/screenshots/28-09-inventory-end.png) | ![详情](../v3-final-review/screenshots/27-item.png) | ![编辑](../v3-final-review/screenshots/28-rc-item-edit.png) |

| 新增/编辑表单 | 存放位置 |
| :---: | :---: |
| ![录入](../v3-final-review/screenshots/27-itemform.png) | ![位置](../v3-final-review/screenshots/27-locations.png) |

### 3. 扫码录入与回收站
| 扫码引导 | 扫码命中 | 扫码未命中 | 扫码异常 |
| :---: | :---: | :---: | :---: |
| ![扫码引导](../v3-final-review/screenshots/28-03-scan-guide.png) | ![命中](../v3-final-review/screenshots/28-rc-scan-found.png) | ![未命中](../v3-final-review/screenshots/28-rc-scan-not-found.png) | ![异常](../v3-final-review/screenshots/28-04-scan-error.png) |

| 回收站空态 | 回收站列表 |
| :---: | :---: |
| ![回收站空](../v3-final-review/screenshots/28-05-trash-empty.png) | ![回收站列表](../v3-final-review/screenshots/28-06-trash-list.png) |

### 4. 用药管理、计划、统计与过敏档案
| 今日用药 | 用药计划 | 用药记录统计 | 过敏分类 | 过敏加载异常 |
| :---: | :---: | :---: | :---: | :---: |
| ![用药](../v3-final-review/screenshots/27-medication.png) | ![计划](../v3-final-review/screenshots/27-planform.png) | ![统计](../v3-final-review/screenshots/27-adherence.png) | ![过敏](../v3-final-review/screenshots/28-rc-allergy-categories.png) | ![过敏异常](../v3-final-review/screenshots/27-allergy-load-error.png) |

### 5. 个人设置、家庭成员与操作记录
| 我的 | 家庭成员展开 | 操作记录 |
| :---: | :---: | :---: |
| ![我的](../v3-final-review/screenshots/27-profile.png) | ![成员](../v3-final-review/screenshots/28-rc-family-members.png) | ![记录](../v3-final-review/screenshots/27-records.png) |

### 6. 材质、大字关怀与小屏适配
| 毛玻璃静态 | 毛玻璃滚动 | 大字模式 | 小屏标准 | 小屏大字 |
| :---: | :---: | :---: | :---: | :---: |
| ![毛玻璃](../v3-final-review/screenshots/28-07-glass-static.png) | ![滚动](../v3-final-review/screenshots/28-08-glass-scroll.png) | ![大字](../v3-final-review/screenshots/28-10-large-text.png) | ![小屏](../v3-final-review/screenshots/28-11-small-screen.png) | ![小屏大字](../v3-final-review/screenshots/28-12-small-large-text.png) |

---

## 四、剩余阻断与建议下一步

1. **小咪掌家记 Codex R5 待修项**：存量库提醒角色增量迁移、计划/卡片规格与剂量单位、过敏核对七态、计划页提醒异常状态、导出权限分级。
2. **新版 56 张已登录实图重拍**：在微信开发者工具保持自动化端口 `9420` 监听（或通过工具界面打开自动化调试）后，针对 `.preview/latest` 执行：
   ```powershell
   node scripts/capture-56-matrix.mjs 9420 docs/evidence/v1-review-20261225/screenshots-56
   ```
3. **上线前真机验收**：VoiceOver/TalkBack 读屏、200% 大字、320px 实际命中区、纯 4G/5G 蜂窝链路与生产加密备份独立恢复演练。
