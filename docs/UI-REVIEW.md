# 小咪工具箱 · UI 覆盖与修复记录

更新：2026-12-14。截图执行：二傻子（2026-12-13）与全权接管代理（2026-12-14 `375×812` 补拍及 5 项微修）。审美复审：`docs/orca/GEMINI-UI-REVIEW.md` 已签署 `390×844` 与 `375×812` 双尺寸终验通过。

本文件只记录**覆盖范围、实际截图与已落地修正**，不代表审美验收结论。

## 1. 截图覆盖（全部本机隔离环境实拍）

| 批次 | 环境 | 路由 | 结果 | 目录 |
| --- | --- | --- | --- | --- |
| RC6 基线（修前） | 375 浅色 / 375 深色大字 / 390 浅色 / 375 浅色(rc3) / 375 深色大字 | 13 | 各自 13 页齐全 | `docs/evidence/2026-12-12/` |
| 修后（有效终验，独立库 `mi-shots-iso`） | 390×844 浅色正常 | 13 | 13/13 ok，issues/errors 空 | `docs/evidence/2026-12-13/rc6d-390-light/`（含同档 `rc6d-375-light/`） |
| 修后（有效终验，独立库 `mi-shots-iso`） | 390×844 深色 + 大字 | 13 | 13/13 ok，issues/errors 空 | `docs/evidence/2026-12-13/rc6d-390-dark-large/`（含同档 `rc6d-375-dark-large/`） |
| 修后状态（独立库 `mi-shots-iso`） | 390×844 浅色 / 深色大字 | 滚动底部（含在库 `item4`）+ 筛选抽屉 + 回收站非空 + 错误态 + 未登录 | 全部实拍通过 | `states-rc6d-390-light/`、`states-rc6d-390-dark-large/`、`states-rc6d-390-item4/` |
| 修后（历史联调库，**已作废仅留审计**） | 375×812 | 13 + 状态 | 因使用了历史联调库，已标作废不作终验依据 | `rc6c-375-*`、`states-375-*` |
| 修后初拍（独立库 `mi-shots-375b`） | 375×812 浅色 / 深色大字 | 13 + 状态 | 实拍发现 5 项细节缺陷（`~ null`、`禁用` 高度拉伸、标签折行、空态顶部留白、图表间距） | `docs/evidence/2026-12-14/rc6d-375b-*`、`states-rc6d-375b-*` |
| **修后终验 v2（独立库 `mi-shots-375b`）** | **375×812 浅色 / 深色大字** | **13 + 状态（含 `item8-longname-top`）** | **43/43 全部实拍复验通过，5 项问题闭环** | `docs/evidence/2026-12-14/rc6d-375b-v2-*`、`states-rc6d-375b-v2-*` |

页面：home、inventory、item、item-form、locations、records、trash、scan、medication、plan-form、adherence、allergy、profile。

## 2. 本轮落地修正（7 文件）

细节与逐行 diff 见 `docs/evidence/2026-12-13/ui-fix-rc6.md` 与 `ui-fix.diff`，此处只列结论：

1. item 底部安全区（`env(safe-area-inset-bottom)`），实拍确认按钮不再贴 Home Indicator。
2. item 图稿底板固定浅暖色，深色主题不再出现黑底方块。
3. item 超长名称：保留全名（P3 口径不变），大字模式字号 44rpx → 36rpx、行高 1.28，8 行压到 4 行。
4. item-form 降级提示增加水平内边距，与卡片对齐。
5. adherence 图表增加左右装订线、大字柱宽 104rpx → 92rpx，日期与「无数据」不再被裁切。
6. profile 深色禁用保存按钮改实底浅字，对比度 8.0:1。
7. 扫码按钮角标描边 3rpx → 4rpx、渐变加深，白线对比度 6.36:1 → 7.75:1。

## 3. 已核实无问题的争议点

内务长卿提出、经检查判定当前实现正常，未改代码：

- plan-form「保存计划」为 sticky 末节点，滚动到底不遮挡时间点（`states-375-dark-large/plan-form-bottom.png`）。
- profile 使用 `.tab-page`，底部 90px + 安全区留白，主题分段控件、导出与退出登录完整露出（`profile-bottom.png`）。
- item-form `save-bar` 为 fixed，表单底部留白 180rpx，大于按钮高度加安全区。

## 4. 未覆盖与原因

- 390×844 与 375×812 双尺寸独立库均已实拍闭环（见 `docs/orca/GEMINI-UI-REVIEW.md`）。
- 真机视觉与真实相机、订阅消息授权：需真实手机（`docs/MANUAL-HANDOFF.md` 组 B）。
- 真实家庭健康数据不得进入截图；本轮全部为 household 1 合成样本。

## 5. 停止条件

视觉迭代以「可验证缺陷修复 + 原设计一致 + 实际体验可用」为止，不为追求差异改产品结构；审美结论由内务长卿签署，冲突由大内总管裁定。
