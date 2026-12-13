# RC6 首轮 UI 修正实施记录（2026-12-13）

执行人：二傻子。依据：内务长卿 2026-12-13 交接单（5 项修正 + 补图要求）。
状态：修正已落地并回归通过；补图受阻于环境（见第五节），未伪造任何截图。

## 一、逐项落地

| 编号 | 页面 | 改动 | 证据 |
| --- | --- | --- | --- |
| 1-a | pages/item/item | `.page` 底部改为 `calc(40rpx + env(safe-area-inset-bottom))`，保留 `constant()` 回退，避免 Home Indicator 遮压「新建计划」与删除区 | ui-fix.diff |
| 1-b | pages/item/item | `.detail-illu` 底板由 `var(--color-bg)`（深色下近黑）改为固定浅暖 `#f6ece0` + 1rpx 暖色描边，深色主题不再出现黑底方块 | ui-fix.diff |
| 1-c | pages/item/item | 详情名**不截断**（受 P3 既有断言约束），改为大字模式更紧凑字号：`.large-text .detail-name { font-size: 36rpx; line-height: 1.28 }`，并将常规态行高固定 1.25 | ui-fix.diff |
| 2 | pages/item-form | 降级提示新增 `entry-hint` 类，`padding-inline: var(--space-4)`，不再贴屏幕最左 | ui-fix.diff |
| 3 | pages/adherence | `.chart-bars` 增加 `padding: 0 var(--space-1)` 与 `box-sizing: border-box`；大字模式柱宽 `104rpx → 92rpx`，6 根柱在 375 宽下可一屏排开，日期与「无数据」不再被卡片左边界裁切 | ui-fix.diff |
| 4 | pages/profile | 昵称保存按钮加 `nickname-save is-idle/is-armed` 动态类；深色禁用态改为实底 `#332e28` + 文字 `#c9bdb1` + 描边，取消 0.45 透明度与去饱和 | ui-fix.diff |
| 5 | custom-tab-bar | 扫码图标描边 `3rpx → 4rpx`、角标 `11rpx → 12rpx`、图标框 `35×30 → 36×31`；按钮渐变加深为 `#45743f → #2f5c39` | ui-fix.diff |

精确 diff（相对本次会话开始时的现场基线）：docs/evidence/2026-12-13/ui-fix.diff，7 个文件、137 行。

## 二、与既有断言的冲突及处理（需内务长卿确认）

`scripts/verify-v31-p3.js` 有明确断言：「详情名不应截断，需可看全名」，原因是 P3 阶段确定「列表卡片两行截断、详情页必须能看全名」。清单第 1 项建议超长名称 2-3 行截断，与该断言直接冲突，测试复跑即失败（实测断言报错：详情名不应截断）。

处理：采用清单给出的另一条路——「更紧凑字号」。保留全名，大字模式字号 44rpx → 36rpx、行高 1.28，8 行压到 5 行左右，首屏不再被挤占。若内务长卿坚持截断，需要同时修改 P3 断言口径，属于验收标准变更，请明确指示后再改。

**2026-12-13 内务长卿确认**：同意保留 P3「详情名不截断、列表两行截断」口径，采用已落地的紧凑字号方案，不改 P3 断言。此项结案。

## 三、回归

- `npm test`：48/48 PASS（含 P3 五项、P4 动效、13 组对比度）
- `npm run verify`：路由矩阵 48/48、CSV 37 例、加密往返 6/6、server 构建全部通过
- 完整输出：docs/evidence/2026-12-13/regression.txt（本轮首次复跑）、本节结论为本轮改后复跑

## 四、可量化对比度

| 元素 | 改前 | 改后 |
| --- | --- | --- |
| 深色昵称保存（禁用） | 0.45 透明度 + 去饱和，实测灰雾不可辨 | `#c9bdb1` on `#332e28` = 8.0:1 |
| 扫码图标（白线/按钮底色） | 6.36:1（`#fff` on `#366a43`），3rpx 细线 | 7.75:1（`#fff` on `#2f5c39`），4rpx |

## 五、补图受阻（未执行，需要环境决定）

要求的三类补图全部需要「隔离后端 + 开发者工具模拟器」，当前两项前提都不成立：

1. 后端：Docker Desktop 守护进程未运行（`docker ps` 报 npipe 连接失败），本机 5432 无监听，隔离栈 45xxx 端口无服务。启动 Docker Desktop 等于启动 WSL2 虚拟机，与大内总管「禁启动 VM」的约束冲突，未执行。
2. 开发者工具：本机 CLI 在 `D:\微信web开发者工具\cli.bat`，当前无该进程。启动它会在所有者屏幕上开窗，属于可见的界面接管，按分工需先获批准，且必须确认连的是隔离模拟器而非生产配置的项目，避免误连生产。

已准备好的补图脚本（未运行，仅通过语法检查）：

```bash
# 1) 生成隔离模拟器（endpoint 指向隔离后端，不是生产）
node scripts/build-mini.mjs simulator http://127.0.0.1:45620 "$TEMP/mi-sim-rc6b"
# 2) 打开自动化端口
D:\微信web开发者工具\cli.bat auto --project "$TEMP/mi-sim-rc6b" --auto-port 9423
# 3) 全路由截图（375 / 390 各一套，浅色正常 + 深色大字）
node scripts/verify-mini-ui.js 9423 docs/evidence/2026-12-13/rc6b-390-light light normal
node scripts/verify-mini-ui.js 9423 docs/evidence/2026-12-13/rc6b-390-dark-large dark large
# 4) 滚到底部 + 状态补图（新增脚本）
node scripts/capture-rc6-states.mjs 9423 docs/evidence/2026-12-13/states-light light normal
node scripts/capture-rc6-states.mjs 9423 docs/evidence/2026-12-13/states-dark-large dark large
```

`capture-rc6-states.mjs` 覆盖：item / plan-form / profile / item-form 滚到底部、inventory 筛选抽屉、trash 非空态、trash 错误态、未登录面板。未登录态与错误态可以在无后端时单独跑，其余需要隔离数据。

需要的决定（二选一）：
- 批准启动本机 Docker 隔离栈（属 WSL2 虚拟机）与开发者工具，我按上面命令补图；
- 或本轮只做代码修正，补图并入所有者批准后的下一轮。

**2026-12-13 内务长卿确认**：本轮禁止启动 VM 与开发者工具，补图不强行执行；保留本文件第五节命令清单与 `scripts/capture-rc6-states.mjs`，待所有者或大内总管批准环境后继续。环境审批已由内务长卿呈请所有者（其事项 70）。

**2026-12-13 22:30 更新（环境已授权，补图部分完成）**：按指令 v2 §1.2.1/§2 启动本机 Docker 与开发者工具后，已完成 375×812 浅色与深色大字两套全路由截图（各 13/13）与两套关键状态/滚动底部补图。对照结果见 `docs/evidence/2026-12-13/shots-index.md` 第三节。390×844 因设备档无法通过 CLI/自动化切换，记为待补。

## 六、边界

未提交、未推送；未改密钥与配置；未连生产；未启 VM；未向所有者索取信息。改动均在已保护快照之后，可随时用 `D:/Code/_snapshots/mi-toolbox-rc6-20261213-221413` 回退。
