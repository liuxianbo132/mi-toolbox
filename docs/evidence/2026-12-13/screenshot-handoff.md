# RC6 截图脱敏核验与初验交接（2026-12-13）

交接对象：内务长卿（业务与视觉初验）
来源：docs/evidence/2026-12-12/ 下 RC6 实拍结果，本文件只做核验与索引，未改动任何截图原件。

## 一、覆盖矩阵

5 组环境，每组 13 个页面，全部齐全（含 trash）：

| 组 | 主题 | 字号 | 宽度 | result.json 时间 |
| --- | --- | --- | --- | --- |
| rc6-light | light | 普通 | 375 | 2026-12-12T04:39:13Z |
| rc6-dark | dark | 大字 | 375 | 2026-12-12T04:40:32Z |
| 375-light-rc3 | light | 普通 | 375 | — |
| 390-light | light | 普通 | 390 | — |
| 375-dark-large | dark | 大字 | 375 | — |

页面清单：home、inventory、item、item-form、locations、records、trash、scan、medication、plan-form、adherence、allergy、profile。

## 二、机器判定结果

rc6-light 与 rc6-dark 的 result.json 中，13 个路由逐条 ok=true，issues=[]，errors=[]，theme 与 large 标记与实际设置一致。RC6 部署与备份证据见同目录 clean-deploy.txt（image mi-codex:rc6，healthcheck OK，加密备份 sha256=f39d31dc…，恢复校验 PASS）。

## 三、脱敏核验

已抽查 profile、home、inventory 三类含身份/业务信息的页面：

- 家庭名称为「本地测试家庭 A」，成员为测试账号，无真实姓名、手机号、地址。
- 物品为合成样本（如「测试牛奶80778新」「Gateway fixture <UUID 截断>」），非真实家庭数据。
- 页面未出现 openid、token、手机号、头像真实照片。
- 唯一提示项：profile.png 中「复制邀请码」显示测试环境邀请码 HB3AOTKQ。该码属本地测试库、不是生产邀请码，内部查看无风险；若将来对外发布截图，需先打码。

## 四、初验建议关注点（按证据顺序看）

1. 视觉一致性：rc6-light 与 375-light-rc3 同主题同宽度，可做前后对比；390-light 看宽屏留白。
2. 大字模式：rc6-dark 为大字+深色，重点看底部导航与列表两行截断是否溢出。
3. 空态与错误态：trash、allergy、records 三页的空态文案与居中。
4. 深色对比度：回归脚本已断言 13 组对比度全部达标（浅色最低 4.73:1，深色最低 5.30:1），可直接引用 docs/evidence/2026-12-13/regression.txt。

## 五、复现与回归

```bash
cd D:/Code/Project/mi-toolbox
npm test        # 48/48 PASS + 静态/资产/会话/库存/用药/主题/导航材质/P3/P4
npm run verify  # 含 server 构建、路由矩阵、续期、CSV 37 例、加密往返 6/6
```

本次回归完整输出：docs/evidence/2026-12-13/regression.txt。
