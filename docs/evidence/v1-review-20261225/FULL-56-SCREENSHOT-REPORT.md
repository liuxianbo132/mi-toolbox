# 小咪掌家记 V1.0｜全 14 页 × 4 模式（56 张）无打码真实截图与进展报告

**生成日期：** 2026-12-25  
**采集来源：** `.preview/latest`（微信开发者工具 `127.0.0.1:9420` 原生渲染，内置示范家庭「小咪示范家」纯内存演示数据，**全程无打码、无脱敏遮挡、非旧图复用**）  
**代码基线：** `feat/backend-migration` / `f3c6af1`（连续提交：`5a25cc8` → `f80c737` → `8a24728` → `f3c6af1` + 工作区待提交的空态居中/库存说明/我的首屏调整与 `item?id=1` 正常详情重拍）  
**数据来源声明：** 本报告 56 张图采集自 `.preview/latest`（纯内存示范家庭「小咪示范家」），**不能替代**真机、真实后端与多账号权限验收。  
**校验结果：** **56 / 56 张全部有效，零重复图、零打码遮挡**（其中 `item` 已补拍 `/pages/item/item?id=1` 正常多批次详情态）。

---

## 一、最新项目进展摘要

| 维度 | 当前状态 | 关键结果 |
| :--- | :--- | :--- |
| **业务代码** | 已提交（未 `push`） | `5a25cc8` + `f80c737`（三态关怀模式、15/15 组高对比 ≥ `7:1`、多任务弱网待核对队列、订阅/日历边界修复、`sql/21` `owner` 角色修复、`sql/23` `text` 身份类型并登记 `migrations.json` 24/24） |
| **预览与目录整洁** | 已完成 | 最新预览收敛至工作区内部 `.preview/latest`（已 `.gitignore`）；`D:\Code\` 下 3 个旧预览已归档至 `D:\Code\Archive\mi-old-previews-20261224\`（仅 `mi-toolbox-dev` 因进程占用暂留） |
| **自动化回归** | 全绿 | `npm run verify`（10/10 前端测试、`server` `tsc` 构建、14 路由/7 组件/286 事件绑定、50/50 家庭接线、47/47 CSV 自测、6/6 加密往返）+ `verify-56-matrix.js`（15/15 ≥ `7:1`） |
| **Docker 隔离库实证** | 已通过 | `mi-wechat-devtools-db-1` 实测 `members.role` 为 `owner: 3 / admin: 0`；`sql/23` 事务干跑 `SQL23_DRYRUN_OK`（已 `ROLLBACK`，零生产影响） |
| **本次 56 图视觉质检** | 已完成抽检 | 6/6 抽检图确认为真实已登录业务页，清晰无打码，浅/深/关怀对比度出色；同时**真实抓出 3 处可立即优化的视觉细节**（见第三节） |

---

## 二、全 14 个页面 × 4 种模式并列实拍（56 张全量）

### 01. 首页 `home`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![home light-standard](screenshots-56/light-standard/light-standard__home.png) | ![home dark-standard](screenshots-56/dark-standard/dark-standard__home.png) | ![home light-care](screenshots-56/light-care/light-care__home.png) | ![home dark-care](screenshots-56/dark-care/dark-care__home.png) |

### 02. 库存列表 `inventory`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![inventory light-standard](screenshots-56/light-standard/light-standard__inventory.png) | ![inventory dark-standard](screenshots-56/dark-standard/dark-standard__inventory.png) | ![inventory light-care](screenshots-56/light-care/light-care__inventory.png) | ![inventory dark-care](screenshots-56/dark-care/dark-care__inventory.png) |

### 03. 物品详情 `item`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![item light-standard](screenshots-56/light-standard/light-standard__item.png) | ![item dark-standard](screenshots-56/dark-standard/dark-standard__item.png) | ![item light-care](screenshots-56/light-care/light-care__item.png) | ![item dark-care](screenshots-56/dark-care/dark-care__item.png) |

### 04. 新增/编辑物品 `item-form`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![item-form light-standard](screenshots-56/light-standard/light-standard__item-form.png) | ![item-form dark-standard](screenshots-56/dark-standard/dark-standard__item-form.png) | ![item-form light-care](screenshots-56/light-care/light-care__item-form.png) | ![item-form dark-care](screenshots-56/dark-care/dark-care__item-form.png) |

### 05. 存放位置 `locations`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![locations light-standard](screenshots-56/light-standard/light-standard__locations.png) | ![locations dark-standard](screenshots-56/dark-standard/dark-standard__locations.png) | ![locations light-care](screenshots-56/light-care/light-care__locations.png) | ![locations dark-care](screenshots-56/dark-care/dark-care__locations.png) |

### 06. 回收站 `trash`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![trash light-standard](screenshots-56/light-standard/light-standard__trash.png) | ![trash dark-standard](screenshots-56/dark-standard/dark-standard__trash.png) | ![trash light-care](screenshots-56/light-care/light-care__trash.png) | ![trash dark-care](screenshots-56/dark-care/dark-care__trash.png) |

### 07. 扫码录入 `scan`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![scan light-standard](screenshots-56/light-standard/light-standard__scan.png) | ![scan dark-standard](screenshots-56/dark-standard/dark-standard__scan.png) | ![scan light-care](screenshots-56/light-care/light-care__scan.png) | ![scan dark-care](screenshots-56/dark-care/dark-care__scan.png) |

### 08. 拍照识别 `photo-recognize`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![photo-recognize light-standard](screenshots-56/light-standard/light-standard__photo-recognize.png) | ![photo-recognize dark-standard](screenshots-56/dark-standard/dark-standard__photo-recognize.png) | ![photo-recognize light-care](screenshots-56/light-care/light-care__photo-recognize.png) | ![photo-recognize dark-care](screenshots-56/dark-care/dark-care__photo-recognize.png) |

### 09. 今日用药 `medication`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![medication light-standard](screenshots-56/light-standard/light-standard__medication.png) | ![medication dark-standard](screenshots-56/dark-standard/dark-standard__medication.png) | ![medication light-care](screenshots-56/light-care/light-care__medication.png) | ![medication dark-care](screenshots-56/dark-care/dark-care__medication.png) |

### 10. 新建/编辑用药计划 `plan-form`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![plan-form light-standard](screenshots-56/light-standard/light-standard__plan-form.png) | ![plan-form dark-standard](screenshots-56/dark-standard/dark-standard__plan-form.png) | ![plan-form light-care](screenshots-56/light-care/light-care__plan-form.png) | ![plan-form dark-care](screenshots-56/dark-care/dark-care__plan-form.png) |

### 11. 用药记录统计 `adherence`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![adherence light-standard](screenshots-56/light-standard/light-standard__adherence.png) | ![adherence dark-standard](screenshots-56/dark-standard/dark-standard__adherence.png) | ![adherence light-care](screenshots-56/light-care/light-care__adherence.png) | ![adherence dark-care](screenshots-56/dark-care/dark-care__adherence.png) |

### 12. 过敏档案 `allergy`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![allergy light-standard](screenshots-56/light-standard/light-standard__allergy.png) | ![allergy dark-standard](screenshots-56/dark-standard/dark-standard__allergy.png) | ![allergy light-care](screenshots-56/light-care/light-care__allergy.png) | ![allergy dark-care](screenshots-56/dark-care/dark-care__allergy.png) |

### 13. 我的（个人设置） `profile`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![profile light-standard](screenshots-56/light-standard/light-standard__profile.png) | ![profile dark-standard](screenshots-56/dark-standard/dark-standard__profile.png) | ![profile light-care](screenshots-56/light-care/light-care__profile.png) | ![profile dark-care](screenshots-56/dark-care/dark-care__profile.png) |

### 14. 操作记录 `records`
| 浅色标准 | 深色标准 | 浅色关怀 | 深色关怀 |
| :---: | :---: | :---: | :---: |
| ![records light-standard](screenshots-56/light-standard/light-standard__records.png) | ![records dark-standard](screenshots-56/dark-standard/dark-standard__records.png) | ![records light-care](screenshots-56/light-care/light-care__records.png) | ![records dark-care](screenshots-56/dark-care/dark-care__records.png) |

---

## 三、视觉质检实锤发现的 3 处细节（已全部修复）

1. **【P1 · 首页关怀模式】提醒卡片宽度仅占左半屏 — 已修复并重拍**：提交 `8a24728` 在 `pages/home/home.wxss` 为 `.home-v3 .care-alert-card` 与 `.home-v3 .care-state-card` 强制 `width: 100% !important`，并已重拍替换 `light-care__home.png` 与 `dark-care__home.png`。
2. **【P2 · 深色库存】筛选统计口径 — 已修复并重拍**：在 `pages/inventory/inventory.wxml` 状态筛选栏下方新增提示「状态筛选按批次计；同一物品含多个到期日批次时会分别计入。」
3. **【P2 · 关怀模式「我的」】首屏可见性 — 已修复并重拍**：在 `pages/profile/profile.wxml` 将「显示与关怀」（关怀模式三态 + 主题）区块上移至「家庭空间」之前，首屏立即可见可切换。

---

## 四、后续上线门槛（截至 2026-12-25 最新状态）

- ~~修复 `.care-alert-card` 宽度 Bug 并复拍确认首页关怀模式~~（**已完成**：提交 `8a24728`，已重拍）。
- ~~库存批次计数说明、关怀模式「我的」首屏上移~~（**已完成**：已重拍更新截图）。
- ~~`sql/23`（`missed → taken` 审计）、`sql/24`（规格/剂量/单位可空列）草案与隔离库干跑、过敏七态区分、管理员 JSON 导出分级~~（**代码与干跑已完成**：待在隔离库正式应用并完成多角色端到端联调）。
- **待人工/真机完成**：VoiceOver/TalkBack 读屏、200% 大字、320px 实际命中区、纯 4G/5G 蜂窝真机及生产加密备份独立恢复演练。
