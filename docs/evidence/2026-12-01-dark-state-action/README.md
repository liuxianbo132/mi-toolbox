# 深色共享空态按钮对比度修复 · 自包含交付证据（2026-12-01）

隔离工作区：`D:/Code/Orca/workplaces/mi-toolbox/fix-dark-state-action`（分支 `liuxianbo132/fix-dark-state-action`，未 commit / 未 push / 未建 PR）。

## 交付内容（4 个文件，未提交）

| 文件 | 变更 | 作用 |
| --- | --- | --- |
| `components/state-view/state-view.wxss` | +7 | `.state-action` 深色覆盖，改用 `--warm-action` |
| `app.wxss` | +30 | 深色令牌块（`--warm-action: #3f7148` 等），与主工作区未提交内容逐字一致 |
| `app.json` | +8 / −3 | `"darkmode": true`、`"themeLocation": "theme.json"`、window 颜色改为 `@` 主题引用 |
| `theme.json`（新增，未跟踪） | 新文件 | 浅/深两套导航栏与背景主题值，供 `themeLocation` 解析 |

本工作区此前已提交的 `.state-action` 修复保持不变，浅色规则 `background: var(--color-primary-ink, #307041); color: #FFFFFF;` 未动，三态语义色（红=过期 / 橙=临期 / 绿=安全）未动。

```css
/* components/state-view/state-view.wxss 末尾 */
@media (prefers-color-scheme: dark) {
  .state-action {
    background: var(--warm-action, #3f7148);
  }
}
```

## 与主工作区未提交主题配置的一致性

主工作区 `D:/Code/Project/mi-toolbox` 全程只读。三个主题文件与主工作区当前未提交内容逐字相同：

```
diff --strip-trailing-cr app.json  <主工作区>/app.json   -> 无差异
diff --strip-trailing-cr app.wxss  <主工作区>/app.wxss   -> 无差异
cmp theme.json <主工作区>/theme.json                     -> 相同
```

Git blob 哈希两边完全相同：

| 文件 | blob |
| --- | --- |
| `app.json` | `dc0905205ab2d69ef8357498ffe87157269f3187` |
| `app.wxss` | `da477b6ffba77d03f83e87aa02567bcabac3ae9b` |
| `theme.json` | `adf12e69cae78d4ff8ba9e9fb5646ae9eae882a3` |

浅色未变的静态核对：`theme.json` 的 `light` 值与改动前 `app.json` 的字面值相同
（导航栏背景 `#faf5ec`、文字 `black`、页面背景 `#faf5ec`），新增的 `backgroundTextStyle: "dark"`
与微信默认值一致；`pages`（13 条）与 `tabBar` 均未变化。

因此相对主工作区，本交付真正新增的只有 `components/state-view/state-view.wxss` 的 7 行；验收时这三个主题文件不要重复应用。

## 自包含验证（只用本工作区文件）

`harness/contrast.js` 直接读取本工作区的 `app.wxss` 与 `components/state-view/state-view.wxss` 计算对比度，输出见 `contrast-log.txt`：

```
dark configuration present in this workspace: true
state-view dark override present: true
WCAG 2.x（AA 正文 4.5:1）
  light .state-action (unchanged)    #FFFFFF on #307041  5.97:1
  dark .state-action before fix      #FFFFFF on #91ca8c  1.90:1
  dark .state-action after fix       #FFFFFF on #3f7148  5.73:1
  dark button vs dark card surface   #3f7148 on #24211d  2.80:1（非文字对比，仅分界）
```

`harness/build.js` 把本工作区的真实 WXSS 机械转换为浏览器 CSS（`page`→`body`、`rpx`→`px`×0.5），`harness/shoot.js` 用 headless Chrome 的 CDP `Emulation.setEmulatedMedia` 模拟 `prefers-color-scheme` 截图并回读 `getComputedStyle`，结果写入 `render-log.json`：

```
light  matchesDark=false buttonBg=rgb(48,112,65)    pageBg=rgb(250,245,236)   // 浅色未变
dark   matchesDark=true  buttonBg=rgb(63,113,72)    pageBg=rgb(23,21,18)      // 修复后 #3f7148
dark   matchesDark=true  buttonBg=rgb(145,202,140)  pageBg=rgb(23,21,18)      // 修复前 #91ca8c
```

深色分支 `pageBg` 变为 `rgb(23,21,18)`（`#171512`），说明本工作区自身的深色令牌已随 `darkmode` 配置生效，不再依赖主工作区未提交状态。

截图（静态 CSS 渲染对照，**不是**开发者工具模拟器或真机截图）：

- `dark-before.png` — 深色改前：浅绿按钮 + 白字，明显发灰
- `dark-after.png` — 深色改后：深绿按钮 + 白字
- `light-after.png` — 浅色改后：与改前一致

复现：

```sh
node docs/evidence/2026-12-01-dark-state-action/harness/contrast.js
node docs/evidence/2026-12-01-dark-state-action/harness/build.js
node docs/evidence/2026-12-01-dark-state-action/harness/shoot.js   # 需要本机 Chrome
```

## 命令结果

| 命令 | 结果 |
| --- | --- |
| `npm test` | 退出码 0，全部 PASS（含 `PASS 142 / FAIL 0` 等），完整输出见 `npm-test.log` |
| `git diff --check` | 退出码 0，无输出（`git-diff-check.log` 为 0 字节） |
| `git status --short` / `git diff --stat` | 见 `git-status.log`：3 个已跟踪文件修改（8/3、30/0、7/0 行），`theme.json` 与本目录未跟踪 |

## 共享组件调用点核对

`state-view` 的 action 按钮出现在 `pages/inventory`（空库存“添加物品”、搜索空态“清除搜索与筛选”）、`pages/home`、`pages/profile`、`pages/medication`、`pages/item`、`pages/records`、`pages/trash`，均为白字实底按钮，且没有任何页面级 `.state-action` 覆盖（全仓 grep 无命中），改动只影响深色下的按钮底色。无按钮的纯标题/描述空态不受影响。

## 剩余人工验证

1. 开发者工具“深色模式”下确认组件 WXSS 的 `@media (prefers-color-scheme: dark)` 在运行时生效（静态浏览器渲染只证明 CSS 级联，不证明小程序 WXSS 编译器行为）；若未生效会回退成旧的低对比外观，不破坏布局。
2. 浅色回归与深浅双向切换是否闪白（`darkmode` 与 `themeLocation` 为本次新引入的全局配置）。
3. 真机验证（iOS/Android 系统深色）。
4. 本次未使用真实测试账号，未在库存空态做真机/模拟器截图。
