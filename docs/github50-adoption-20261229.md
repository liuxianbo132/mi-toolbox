# mi-toolbox（小咪掌家记）｜GitHub50 开源项目核实与第一批落地台账

**日期**：2026-12-29  
**作用范围**：仅限 `D:\Code\Project\mi-toolbox`（不改备份目录 `mi-toolbox-backup-20261229-1412-before-github50`，不动其他项目）  
**基线架构**：原生微信小程序（WXML / WXSS / JS）+ 独立后端 Node 24 / Fastify（`server/`，Docker `node:24-bookworm-slim`、`read_only: true`、`mem_limit: 512m`）+ PostgREST v16.6 + PostgreSQL 17（SQL 迁移至 24）  
**执行原则**：只用真正适配本项目痛点的能力，不适配的绝不硬塞；严守不改数据契约/schema/RLS/JWT、不泄用户数据与密钥、不接付费服务、不自动 commit/push 四条红线。

---

## 0. 实时执行状态看板（逐项更新）

| 批次项 | 任务内容 | 当前状态 | 产物 / 证据 | 更新时间 |
| :---: | :--- | :---: | :--- | :--- |
| **1** | 11 个 GitHub50 目标仓库官方核实（owner/许可/维护/依赖/数据流） | **已完成** | 本文 §1–§2（直连 GitHub API 实查） | 2026-12-29 14:48 |
| **2** | 工作流与去 AI 味设计规范落地（合并既有去 AI 味 18 条） | **已完成** | [`docs/agent-workflow.md`](agent-workflow.md)（五步工程流 + 第三方准入四步门禁 + D01–D18 去 AI 味自检） | 2026-12-29 14:51 |
| **3** | MarkItDown 后端兼容评估 + 默认关闭隔离原型（Excel/Word → Markdown） | **已完成** | [`tools/markitdown-prototype/`](../tools/markitdown-prototype/README.md)（18/18 自测全绿，默认关闭，不进小程序包） | 2026-12-29 14:55 |
| **4** | Public APIs 公开条码/食品营养/保质期接口国内可达性与条款实测 | **已完成** | 本文 §5（8 组接口双路径实测，零用户数据外发，本批均不硬接进产品代码） | 2026-12-29 14:58 |
| **5** | Graphify / Understand Anything 本地解析源码审计（不安装、不上传） | **已完成（等确认）** | 本文 §6（均不原生支持 `.wxml`/`.wxss`，未安装，建议暂缓/不用） | 2026-12-29 14:58 |
| **6** | 明确排除项登记（Firecrawl/Scrapling/多 Bot/TradingAgents/RuView） | **已完成** | 本文 §7（零引入） | 2026-12-29 14:48 |
| **验收** | 运行项目既有测试/验证脚本并留存实际输出 | **已完成** | 本文 §8（5 组既有校验 + MarkItDown 18/18 全绿） | 2026-12-29 14:58 |

---

## 1. 产品经理视角：本批落地可行性与投入产出判断

1. **高 ROI 立刻落地（规则与工程提效）**：工作流约束（Matt Pocock / Spec Kit / Karpathy / Ponytail）与视觉去 AI 味检查（Impeccable / UI UX Pro Max / Taste Skill + 既定 18 条）以纯文档规范落地到 `docs/agent-workflow.md`，**零外部依赖、零包体开销、零供应链风险**，且直接服务后续小程序功能与视觉迭代。
2. **中 ROI 隔离试跑（MarkItDown）**：小咪掌家记已有「物品 CSV / 家庭 JSON 导出」与「旧云 CSV 迁移」链路，但部分家庭用户有从旧 Excel/Word 清单批量整理物品的潜在需求。鉴于现有 `server/` 为精简 Node 24 容器（`read_only: true`、`512m` 内存上限），**严禁把 Python + pandas + onnxruntime 塞进现有 Fastify 镜像或小程序包**；正确做法是建立默认关闭、完全独立的 Python 原型工具（`tools/markitdown-prototype/`），先跑通纯离线 Excel/Word → Markdown 与库存表提取，若未来产品确认立项再以独立 internal sidecar 接入。
3. **低/条件 ROI 仅调研不硬接（Public APIs）**：小咪掌家记当前已有「本家庭条码库命中 + AI 拍照识图（`qwen3.8-flash` 约 ¥0.0014/次）」。公开免费条码 API（尤其是面向中国 69 码的商品库）在免费额度、国内直连稳定性、数据覆盖率与 ODbL/商业条款上存在明显短板；因此本批**只做公开样例实测与选型建档，绝不把条款不清或高超时接口塞进产品代码**。
4. **低 ROI 暂缓/不用（Graphify / Understand Anything）**：当前仓库代码量精简（14 页面 + 7 组件 + 11 个服务端文件 + 24 个 SQL 文件），且项目已有 `verify-route-matrix.mjs` 自动维护页面/组件/事件矩阵。源码审计已证实两者**均不原生解析小程序 `.wxml`/`.wxss`**（Understand Anything 还缺少 `.sql` 解析），现阶段引入反而增加重依赖与维护噪音，建议暂缓/不用。

---

## 2. GitHub50 目标仓库官方核实清单（直连 GitHub API 实测，2026-12-29）

> 所有 `owner/repo`、Stars、SPDX 许可证、最后推送时间与依赖均通过 `https://api.github.com/repos/{owner}/{repo}` 及官方源码清单直接核验；存在历史 owner 迁移的已标注重定向事实。

| # | 视频项目 | 官方 `owner/repo`（核实链接） | 许可证 | 维护状态（Stars / 最近推送） | 核心技术栈与关键依赖 | 数据流向与外联边界 | 本批结论 |
| :---: | :--- | :--- | :---: | :--- | :--- | :--- | :---: |
| **#32** | **MarkItDown** | [`microsoft/markitdown`](https://github.com/microsoft/markitdown) | **MIT** | 活跃（`205,182★`，pushed `2026-12-14`，未归档） | Python `>=3.10,<3.15`；核心依赖 `beautifulsoup4` / `markdownify` / `magika` / `defusedxml` / `charset-normalizer`；可选 `xlsx(pandas, openpyxl)`、`docx(mammoth, lxml)`、`pdf(pdfminer.six, pdfplumber)` | **默认纯本地离线转换**；仅在显式传入 `llm_client`、`docintel_endpoint` 或第三方 plugin 时才外联。关闭插件且不配 LLM/Azure 即零出网 | **采用（独立隔离原型，默认关闭）** |
| **#29** | **Public APIs** | [`public-apis/public-apis`](https://github.com/public-apis/public-apis) | **MIT** | 活跃（`506,939★`，pushed `2026-12-27`，未归档） | 纯 Markdown 索引仓库（校验脚本为 Python），无运行时 SDK 依赖 | 目录本身无运行期数据流；所列第三方 API 的隐私/条款/SLA 须逐个独立核查 | **采用（仅作选型检索目录）** |
| **#24** | **Impeccable** | [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable) | **Apache-2.0** | 活跃（`132,330★`，pushed `2026-12-29`，未归档） | Rust 引擎 + Node/Bun CLI（`impeccable@4.13.22`）+ 多平台 Skill 模板；含确定性反 AI slop 规则与 `critique`/`audit`/`polish` 指令 | 本地规则检测与提示词模板；CLI 安装会向项目写入多平台代理配置及下载校验引擎二进制 | **借规则采用（不整包安装）** |
| **#15** | **UI UX Pro Max** | [`nextlevelbuilder/ui-ux-pro-max-skill`](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | **MIT** | 活跃（`175,080★`，pushed `2026-12-29`，未归档） | Python 检索脚本 + Node CLI（`ui-ux-pro-max-cli`）+ 194 条设计推理规则与行业色板/字体/反模式库（偏向 Web/React/SwiftUI/Flutter） | 本地 CSV/规则检索与 Skill 注入；未发现默认遥测，但整包偏通用 Web 营销页，与微信小程序 WXSS 体系不直接兼容 | **借规则采用（不整包安装）** |
| **#23** | **Taste Skill** | [`Leonxlnx/taste-skill`](https://github.com/Leonxlnx/taste-skill) | **MIT** | 活跃（`134,722★`，pushed `2026-12-28`，未归档） | JS + `SKILL.md`（`taste-skill` / `taste-copywriting`），强调风格锚点、参考图、反套话文案与浏览器响应式自检 | 本地规则与本地浏览器核验；面向 Web 官网/仪表盘，需转译为小程序双尺寸实拍验收 | **借规则采用（不整包安装）** |
| **#3** | **Matt Pocock Skills** | [`mattpocock/skills`](https://github.com/mattpocock/skills) | **MIT** | 活跃（`359,738★`，pushed `2026-12-28`，未归档） | Shell 脚本 + 模块化 `skills/`（含 `grill-me`、`handoff`、`SCOPE.md`、`GLOSSARY.md` 等工程实践） | 本地 Agent 技能；注意插件模式会自动更新（与“锁版本审计”原则冲突），且多为通用 TypeScript/Web 仓库工作流 | **借规则采用（不整包安装）** |
| **#44** | **Spec Kit** | [`github/spec-kit`](https://github.com/github/spec-kit) | **MIT** | 活跃（`157,442★`，pushed `2026-12-24`，未归档） | Python CLI `specify-cli`（`>=3.11`，依赖 `typer`/`rich`/`pydantic`/`mcp`/`lark`），内置 `constitution`/`spec`/`plan`/`tasks`/`checklist` 模板 | 离线包化模板，本地脚手架生成；但整套 SDD 仪式偏重，与本项目现有轻量 `docs/briefs/` + `agent-engine/` 体系重叠 | **借规则采用（不装 CLI）** |
| **#8** | **Karpathy Skills** | [`multica-ai/andrej-karpathy-skills`](https://github.com/multica-ai/andrej-karpathy-skills)（原 `forrestchang/andrej-karpathy-skills` 已重定向迁移） | **NONE（无 LICENSE 文件）** | 低活跃（`243,738★`，最后推送 `2026-04-20`，8 个月未更新） | 仅单个 `CLAUDE.md` 文本（约 70 行，零代码、零依赖） | 无运行代码、无网络调用；**合规风险：仓库无开源许可证（默认保留所有权利），不得直接拷贝原文入库** | **仅借鉴思想重写（不安装、不复制原文）** |
| **#9** | **Ponytail** | [`DietrichGebert/ponytail`](https://github.com/DietrichGebert/ponytail) | **MIT** | 活跃（`221,369★`，pushed `2026-12-14`，未归档） | JS 插件与 Skill 集（`v5.4.0`，零第三方生产依赖；本机 `~/.codex/skills/ponytail` 已预装 MIT 技能） | 纯本地提示词规则与可选本地 hooks，零外部网络调用 | **借规则采用（已融合入工作流规范，不往仓库装插件）** |
| **#16** | **Graphify** | [`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify)（原 `safishamsi/graphify` 已迁移；默认分支 **`v8`**） | **Apache-2.0** | 极活跃（`166,104★`，pushed `2026-12-28`，`v0.9.137`，未归档） | Python `>=3.11.5,<3.15`（包名 `graphifyy`）；依赖 `networkx`、`numpy`、`rapidfuzz`、`pyyaml` 及 **25+ `tree-sitter-*` 语法包** | **双路径数据流**：① `extract.py` 纯本地确定性 AST 解析（零出网）；② `llm.py` 语义抽取或 `graphify add` 抓链会外联模型/URL；若开启 hooks 会注入 `PreToolUse` 提示。原生不支持 `.wxml`/`.wxss` | **暂缓（已审源码，未安装，等确认）** |
| **#45** | **Understand Anything** | [`KnowifyLab/Understand-Anything`](https://github.com/KnowifyLab/Understand-Anything)（原 `Lum1104/Understand-Anything` 已迁移） | **MIT** | 活跃（`98,138★`，pushed `2026-12-27`，未归档） | TypeScript pnpm monorepo（`pnpm@10.6.2`、`web-tree-sitter` WASM、`graphology`、`minisearch`、`@vue/compiler-sfc`、React/Vite Dashboard） | 工具本体无回传服务器（`SECURITY.md` 声明本地只写 `.ua/`），但核心图谱解释依赖多 Agent 调用宿主 LLM；不支持 `.wxml`/`.wxss`/`.sql` | **不用 / 暂缓（已审源码，未安装）** |

> **关键核实发现（纠偏）**：
> 1. 三个仓库已发生官方 owner 迁移：`forrestchang/andrej-karpathy-skills` → `multica-ai/andrej-karpathy-skills`、`safishamsi/graphify` → `Graphify-Labs/graphify`（默认分支为 `v8`）、`Lum1104/Understand-Anything` → `KnowifyLab/Understand-Anything`。
> 2. `multica-ai/andrej-karpathy-skills` **缺少 `LICENSE` 文件**，按合规要求绝不整段抄录或安装，仅以自有表述吸收其四条工程思维原则。
> 3. `pbakaus/impeccable`、`nextlevelbuilder/ui-ux-pro-max-skill`、`mattpocock/skills` 的整包安装会写入多个 IDE/Agent 隐藏目录或开启自动更新，违反本批“只借规则、未审不装、最小改动”原则，故全部只提炼规则进入项目文档。

---

## 3. 工作流与去 AI 味设计规范落地（目标 #2）

- **状态**：**已完成**
- **产物**：[`docs/agent-workflow.md`](agent-workflow.md)（仓库此前无同类工程与 UI 规范总文档，无重复建设；未整包安装任何第三方 Skill）。
- **核心合并内容**：
  1. **五步工程流**：对齐需求与开源调研（Matt Pocock `grill-me` / Karpathy 假设显式化）→ 分级轻量规格（Spec Kit `Spec/Plan/Tasks/Checklist`）→ 最小完整改动与 `shortcut:` 债务标注（Ponytail + Karpathy 手术式修改）→ 必跑验证矩阵与独立审查（对接本项目 `npm run verify` 与 `agent-engine/`）→ 含跳过项与残余风险的交接尾注。
  2. **第三方 Skill/工具准入四步门禁**：官方核实与 LICENSE 检查（无 LICENSE 禁拷贝）→ 源码数据流审计 → 隔离安装与锁版本 → 文档留档获确认后启用。
  3. **去 AI 味 18 条（`D01`–`D18`）**：按“风格锚点与布局 / 视觉克制与 Tokens / 界面降噪 / 真实文案与诚实示能 / 动效四态与双审”五组收口，直接锚定小咪 V3 暖奶油母版、`app.wxss` 变量与 `375×812` + `390×844` 双尺寸深浅大字验收标准。

---

## 4. MarkItDown 后端兼容评估与隔离原型（目标 #3）

- **状态**：**已完成（独立隔离原型 18/18 自测通过，默认关闭）**
- **产物**：
  - [`tools/markitdown-prototype/converter.py`](../tools/markitdown-prototype/converter.py)（CLI + 仅本机回环 HTTP Sidecar，默认关闭 `MI_MARKITDOWN_ENABLED=0`，纯离线 `enable_plugins=False`）
  - [`tools/markitdown-prototype/test_prototype.py`](../tools/markitdown-prototype/test_prototype.py)（合成脱敏 `.xlsx` / `.docx` 全量自测）
  - [`tools/markitdown-prototype/requirements.txt`](../tools/markitdown-prototype/requirements.txt)（锁死 `markitdown[xlsx,docx]==0.1.10`）
  - [`tools/markitdown-prototype/README.md`](../tools/markitdown-prototype/README.md)（架构边界、运行说明与未来接入方案）
  - [`project.config.json`](../project.config.json) 已将 `tools` 加入 `packOptions.ignore`，[`.gitignore`](../.gitignore) 已忽略 `tools/markitdown-prototype/.venv/`

### 4.1 后端架构兼容性与接入点评估（真实判断）
1. **不兼容直接塞入现有 `server/` 主容器**：现有 `server/Dockerfile` 基于 `node:24-bookworm-slim`（`read_only: true`、`mem_limit: 512m`），不含 Python；实测仅安装 `markitdown[xlsx,docx]==0.1.10` 就需拉入 26 个包（含 `pandas`、`numpy`、`magika`、`onnxruntime`），本地隔离 `.venv` 磁盘实占 **`188.3 MB`**。强塞进 Node 镜像会破坏精简容器并带来 OOM 风险。
2. **兼容独立 Sidecar / 离线工具形态**：可参照现有 `tools/ai-recognition-poc/` 与 Docker `internal` 网络模式，未来如需上线，在独立 Compose profile 增加无外网、无数据库凭据的内部 Python sidecar，Fastify 通过 `MI_MARKITDOWN_ENABLED=0`（默认关）按需转发预览，正式入库仍走既有 `create_stock_batches_atomic` RPC，**不改数据契约、schema、RLS 或 JWT**。
3. **接入点纠偏（实测发现）**：
   - **数据导出升级：不适用（方向相反）**。MarkItDown 负责 Office/PDF → Markdown，而非 JSON/CSV → Excel/Word；现有 `utils/export.js` 已原生支持 CSV/JSON 导出，如要新增 Markdown 摘要导出，用纯 JS 30 行直接拼接即可，绝不应为此引入 188 MB Python 栈。
   - **导入旧表格/Word 清单解析：有条件适用，且实测暴露两大坑点**：
     1. **Excel 13 位条码精度丢失**：`markitdown` 内部调用 `pandas.read_excel()`，当条码列存在空单元格时会被转为浮点并输出科学计数法（如 `6901234567890` → `6.901235e+12`）。原型已在解析层拦截科学计数法条码并告警置空防写脏数据；若未来正式做 Excel 导入，`.xlsx` 应直接用 Node 侧无损表格解析器或 Python `openpyxl(read_only=True)` 读原始文本单元格，而非经由 MarkItDown 转 Markdown 再回解析。
     2. **普通 Word 表格空表头**：未设置“标题行重复（`<w:tblHeader/>`）”的 Word 表格经 `mammoth + markdownify` 转换后会输出空首行 `|  |  |  |`，且 `*` 等符号会被转义为 `\*`。原型已实现空表头自动上提与 Markdown 反转义兼容。
   - **核心结论**：MarkItDown 的真正强项是**把非结构化 Word（`.docx`）/ 杂乱文档离线清洗成可读 Markdown 供人工核对或后续 AI 辅助整理**；纯结构化 `.xlsx` 精确入库不应依赖它中转。

### 4.2 实测结果与样例输出（18/18 PASS）
执行命令：`tools/markitdown-prototype/.venv/Scripts/python.exe tools/markitdown-prototype/test_prototype.py`

- 默认关闭门禁（未设 / `0`）→ `MARKITDOWN_DISABLED`（503）**PASS**
- 脱敏样例 `.xlsx` / `.docx` 离线转换 + 中文保留 + 字段归一 + 科学计数法条码拦截 **PASS**
- 安全护栏（`.txt` 拒绝、损坏 ZIP 拒绝、超体积拒绝、ZIP 炸弹拒绝）**PASS**
- 回环 HTTP Sidecar（默认关闭 503 + 显式开启 200）**PASS**

**样例 Excel（`.xlsx`）实际 Markdown 输出片段**：
```markdown
## 食品与日用
| 物品名称 | 分类 | 品牌 | 规格 | 数量 | 单位 | 生产日期 | 到期日 | 存放位置 | 条码 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 纯牛奶 | 食品 | 示例牧场 | 250ml | 6 | 盒 | 2026-12-20 | 2027-06-18 | 冰箱冷藏 | 6.901235e+12 | 早餐饮用 |
| 抽纸 | 日用品 | 示例洁柔 | 120抽 | 4 | 包 | NaN | NaN | 客厅储物柜 | NaN | 无到期日 |

## 家庭常备药
| 物品名称 | 分类 | 品牌 | 规格 | 数量 | 单位 | 到期日 | 存放位置 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 布洛芬缓释胶囊 | 药品 | 示例药业 | 0.3g\*20粒 | 1 | 盒 | 2028-03-31 | 客厅药箱 | 退热止痛，按说明书服用 |
```

**样例 Word（`.docx`）实际 Markdown 输出片段**：
```markdown
# 家庭旧库存整理清单（合成样例）

说明：用于验证离线 Word 转 Markdown 与库存字段预解析，不含任何真实用户数据。

|  |  |  |  |  |  |
| --- | --- | --- | --- | --- | --- |
| 物品名称 | 分类 | 数量 | 单位 | 到期日 | 存放位置 |
| 全麦吐司 | 食品 | 1 | 袋 | 2027-01-03 | 餐桌面包箱 |
| 儿童体温贴 | 药品 | 2 | 盒 | 2027-11-30 | 卧室药箱 |
| 宠物猫罐头 | 其他 | 3 | 罐 | 2028-02-15 | 阳台零食架 |
```

---

## 5. Public APIs 条码/食品营养/保质期接口实测选型（目标 #4）

- **状态**：**已完成（仅公开样例实测，零用户/家庭数据外发；本批均不接入产品代码）**
- **测试纪律**：全部请求仅使用公开文档样例条码（`3017620422003` Nutella、`5449000000996` 可口可乐 330ml、公开 69 码 `6901668002532`/`6928804011142`/`6921168509256`、`3600550964707` 洗护）与通用英文词（`whole milk` / `ibuprofen`），严禁发送任何真实家庭物品、用户 ID 或用药记录。
- **双路径实测方法**：同时记录 **国内直连（`curl -4 --noproxy '*'`，8s 建连/12s 总超时）** 与 **本机默认系统路由（验证真实载荷与 69 码命中质量）**，以客观区分「网络可达性」与「数据质量」。

### 5.1 候选接口实测对比矩阵（2026-12-29）

| 候选接口 | 场景 | 国内直连实测（`--noproxy '*'`） | 载荷与命中质量实测 | 免费额度与鉴权 | 条款 / 许可证 / 隐私边界 | 选型结论 |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **Open Food Facts**<br>`world.openfoodfacts.org`<br>`cn.openfoodfacts.org` | 食品条码 + 营养/过敏原 | **波动可达**：首连 `world` DNS 8s 超时一次，后续 `0.77–5.06s`（`cn` 子域 `1.36s`） | 欧美品项佳（Nutella 含营养+过敏原）；**中国 69 码命中不稳定（2/3）**：命中农夫山泉 `550ml` 与可口可乐 `330ml`（但均缺营养/过敏原字段），`6901668002532` 返回 404 | 免费免 Key（需自定义 `User-Agent`）；官方建议单 IP 读接口低频访问，高并发需走批量导出镜像 | **ODbL**（必须署名来源 + 衍生修正须 Share-Alike）；图片为 **CC BY-SA**；只传条码，不传用户身份 | **唯一候选备选（暂缓接入）**<br>可作未来“服务端可选条码兜底 + 本地缓存”，但须先处理 ODbL 署名与国内超时回退 |
| **Open Beauty Facts / Open Products Facts** | 日化洗护 / 通用商品条码 | **不可达**：直连均 8s DNS 超时 | 默认路由下 `3600550964707` 命中法文洗护（5.4s），`OPF` 未命中（5.3s）；国内日用品覆盖极薄 | 同 Open Food Facts（免费免 Key） | ODbL + CC BY-SA | **不接**<br>国内直连超时且国内 69 码日化覆盖过低 |
| **ShelfDays**<br>`shelfdays.nuttakul-sv.workers.dev` | 食品常温/冷藏/冷冻保质期参考 | **不可达**：直连 8s 建连超时（`*.workers.dev` 国内受限） | 默认路由 3.2s 返回，内置 **USDA FSIS FoodKeeper** 661 种英文食品（2018 年美标） | 免费免 Key，120 次/分钟/IP | 应用代码 MIT；但页面自注底层 FoodKeeper **无明确确认许可证**，个人 `workers.dev` 无 SLA，请求元数据经 Cloudflare | **不接线上 API**<br>启发：若未来要“常见生鲜保质期参考”，应基于国内国标整理**离线静态中文词表**内置，绝不在线调个人 Worker |
| **USDA FoodData Central**<br>`api.nal.usda.gov/fdc/v1` | 权威营养成分参考 | **可达但偏慢**：直连 `3.39s`（HTTP 200） | 英文关键词检索命中 `165,187` 条，每条含详细营养素；**非条码主键接口**，以美国食品为主 | 免费注册 `data.gov` Key（1,000 次/小时/IP）；`DEMO_KEY` 仅 30 次/小时、50 次/天 | **美国联邦政府 Public Domain**（商用允许，要求标注来源且不得暗示背书）；无用户隐私回传 | **暂缓 / 不接条码链路**<br>条款最干净，但英文非条码主查，与“扫码入库”场景不匹配 |
| **UPCitemdb（Trial）**<br>`api.upcitemdb.com/prod/trial/lookup` | 通用零售 UPC/EAN 条码 | **不可达**：直连均 8s 建连超时 | **严重错码污染**：默认路由 5.76s 把中国农夫山泉 `6921168509256` 错判成英国婴儿尿布包（`Allis Baby Changing Bag £32.99`） | 免费 Trial 仅 100 次/天、6 次/分；商用须付费（DEV/PRO） | Free 层无 SLA 且限单并发；商用需付费订阅，不满足“不接付费服务”红线 | **明确不用**<br>国内不可达 + 69 码错配严重 + 商用收费 |
| **RollToolsApi / mxnzp**<br>`www.mxnzp.com/api/barcode/...` | 国内 69 码商品查询 | **国内极快**：直连 `0.14s`（HTTP 200） | 未带 `app_id` 直接拒服（`code: 20005`）；需关注公众号注册并消耗 ROLL 币额度 | 无免注册免费额度；免费测试额度动态变动，长期使用涉付费资源包 | 官网明示**「免费 API 均属于网络收集，不可用于商业行为」**，数据来源与隐私条款不清晰 | **明确不用**<br>条款不合规（非商用/来源不明）且涉收费 |
| **DailyMed (NIH/NLM)**<br>`dailymed.nlm.nih.gov` | 药品说明书参考 | **不可达**：直连 8s DNS 超时 | 默认路由 5.65s 返回 1,525 条英文 FDA 药品说明书（`IBUPROFEN`） | 免费免 Key | 美国国立医学图书馆公开数据；但仅限美国 FDA 药品，**不覆盖中国国药准字药品**且小咪不提供临床诊疗 | **不用**<br>国内不可达且不覆盖中国家庭药品 |

### 5.2 产品经理选型结论（给四百五老大的真话）
1. **本批不将任何外部条码/营养 API 接入小咪掌家记产品代码**：所有实测公开接口均存在硬伤——国内直连稳定的免费条码库（`mxnzp`）条款禁止商用且来源不明；条款干净的欧美库（`Open Food Facts`、`USDA`）对国内日常 69 码覆盖不全、缺少国内中小品牌与营养信息，且国内直连存在 DNS/跨境延迟抖动；`UPCitemdb` 甚至在 69 码上出现严重错码污染。
2. **现有架构其实更优**：小咪掌家记已具备「**本家庭已录入条码瞬间命中（0 延迟、0 隐私外泄） + AI 拍照识图 `qwen3.8-flash`（3.5s、理论 ¥0.0014/次、直接读中文包装与日期）**」。把扫码未命中时直接引导至拍照识图/手工录入，比强接不稳定国外条码库体验更好、隐私更安全。
3. **保留接口位**：如需后续做“进口食品条码辅助补全”，仅推荐在服务端（绝不在小程序端直连，避免配置境外合法域名与泄露终端 IP）对 **`Open Food Facts`** 做可选、默认关闭、带 2s 超时熔断和本地只读缓存的尝试，并严格落实 UI 侧 ODbL 来源署名。

---

## 6. Graphify / Understand Anything 本地解析源码评估（目标 #5）

> **纪律核对**：本轮未全局安装、未本地安装、未向任何外部服务上传项目代码，全部结论基于直接审阅上游 GitHub 仓库源码与 `SECURITY.md` / 依赖清单。

### 6.1 Graphify（`Graphify-Labs/graphify` @ `v8` / `v0.9.137`）
- **本地解析能力（源码实查）**：
  - `graphify/extract.py` 基于 `tree-sitter` 做确定性本地 AST 抽取，不调用 LLM、不发网络请求；
  - `graphify/detect.py` 中 `CODE_EXTENSIONS` 覆盖 `.js` / `.mjs` / `.ts` / `.sql` / `.sh` / `.json` / `.yaml` / `.css` 等，`DOC_EXTENSIONS` 覆盖 `.md` / `.html` 等；
  - **缺失适配**：`CODE_EXTENSIONS` **不包含 `.wxml` 与 `.wxss`**（小程序页面模板与样式无法原生构建符号图谱，仅能靠 `rcfile` 勉强把 `.wxss` 映射为 `.css`，`.wxml` 仍无原生语法支持）。
- **隐私与外联边界（源码实查 `SECURITY.md` + `graphify/llm.py`）**：
  - 纯 AST 模式本地离线，且 `graphify/security.py` 内置 `redact_secrets` 与 SSRF 防护；
  - **风险点**：一旦触发语义抽取（`graphify/llm.py` 或默认 Claude Code subagent 管线）或 `graphify add <url>`，会把文件内容/片段送往外部模型或外联抓取；且其安装命令会写入 `PreToolUse` hooks 劫持工具检索习惯。
- **安装成本与 ROI**：需在独立 Python venv 安装 25+ 个 `tree-sitter-*` 原生包 + `networkx`/`numpy`/`rapidfuzz`。`mi-toolbox` 当前核心源码仅约百余文件，且已有 `scripts/verify-route-matrix.mjs` 精确覆盖 WXML/JS 组件与事件绑定。
- **结论**：**暂缓（待老板确认）**。当前阶段不建议安装；仅当未来多端扩张（如新增独立管理后台或跨仓库复用）且需要仅针对 `server/` + `sql/` + `scripts/` 构建纯 AST 依赖图时，再经确认于独立 venv 试跑纯离线模式（`--no-llm` / 禁用 hooks）。

### 6.2 Understand Anything（`KnowifyLab/Understand-Anything` @ `main`）
- **本地解析能力（源码实查）**：
  - `understand-anything-plugin/packages/core/package.json` 使用 `web-tree-sitter` WASM + `typescript` + `graphology` + `minisearch` + `@vue/compiler-sfc`；
  - **缺失适配**：依赖中**无 `.wxml`、无 `.wxss`、无 `.sql`** 解析器，对小咪掌家记最关键的「小程序页面层 + PostgreSQL 24 份迁移/RLS 层」覆盖率严重不足。
- **隐私与外联边界（源码实查 `SECURITY.md` + `package.json`）**：
  - 工具本体不向第三方服务器回传（只写本地 `.ua/` 目录，Dashboard 文件接口带访问令牌与路径白名单）；
  - 但其核心卖点（`understand` 教学图谱、概念分层与问答）依赖 `understand-anything-plugin/agents/` 多 Agent 编排调用宿主 LLM，Token 消耗显著且无法脱离大模型单独产生高价值结果。
- **安装成本与 ROI**：需 `pnpm@10.6.2` workspace 构建 + 多个 native/WASM tree-sitter 依赖 + React/Vite Dashboard，体量远超本项目当前需求。
- **结论**：**不用 / 暂缓**。不安装、不引入。

---

## 7. 本批明确排除项目（目标 #6）

以下项目经核对业务定位与安全边界，**本批一律不引入、不建原型、不改产品代码**：
- **网页抓取类（`Firecrawl`、`Scrapling`）**：小咪掌家记是家庭自管库存与用药记录工具，无公网批量抓取商品页需求；强行接入会引入反爬对抗、目标站服务条款违约及出网面扩大风险。
- **多 Bot / 自主组织类（`OpenClaw`、`Hermes`、`Paperclip`、`Agency Agents`）**：项目已有轻量零依赖的 `agent-engine/` 双 Agent 审核机制，引入重型多 Bot 编排框架纯属过度设计并扩大权限攻击面。
- **垂类无关项目（`TradingAgents`、`RuView`）**：分别面向金融交易与射频/感知等非相关场景，与家庭保质期及用药管理完全无关。

---

## 8. 项目既有测试与验收结果（2026-12-29 实跑）

| 验证项 | 命令 | 实测结果 | 耗时 |
| :--- | :--- | :--- | ---: |
| **全量主回归** | `npm run verify` | **PASS**（167/167 静态自检、17 类资产、14 路由/7 组件/292 事件绑定、`server` `tsc` 编译通过、50/50 家庭前端接线、47/47 CSV 迁移自测、6/6 加密往返） | 8.88s |
| **V3.1 录入与识图专项** | `node scripts/verify-v31-intake.js` | **PASS**（猫耳弹层、多批次录入、无到期日、原子 RPC、双协议 AI 识图降级） | 0.24s |
| **微信用药提醒专项** | `node scripts/verify-medication-reminder.mjs` | **PASS**（SQL 21、AES-GCM、模板 4471、跨日时区、限流/并发幂等、HTTP +1 校验、日历与 Webhook） | 0.49s |
| **公开发布门禁（含小程序打包校验）** | `node scripts/verify-public-release-gates.mjs` | **PASS 6/6**（`build-mini.mjs release` 产出不含 `tools/` 与 `server/`） | 1.21s |
| **56 态矩阵与关怀对比度** | `node scripts/verify-56-matrix.js` | **PASS**（56/56 路由模式接线 + 15/15 关怀对比度 ≥ `7:1`） | 0.12s |
| **MarkItDown 隔离原型自测** | `tools/markitdown-prototype/.venv/Scripts/python.exe tools/markitdown-prototype/test_prototype.py` | **PASS 18/18**（默认关闭 503、脱敏 `.xlsx`/`.docx` 离线转 Markdown、科学计数法条码拦截、ZIP 炸弹护栏、回环 Sidecar） | <3s |

### 红线自查确认
- 数据契约（`docs/data-contract.md`）、数据库 schema、`sql/`、`server/src/`、RLS、JWT、`.env`、密钥、备份目录 `mi-toolbox-backup-20261229-1412-before-github50`：**零改动**。
- 第三方 Skill / Graphify / Understand Anything / 付费 API：**零安装、零接入**。
- Git 提交 / 推送：**未执行**（保留工作区待四百五老大审阅）。

---

## 9. 第二批落地：Excel 无损导入 + 纯 JS Markdown 摘要导出（2026-12-29）

> **备份边界**：动工前备份位于 `D:\Code\Project\mi-toolbox-backup-20261229-1602-before-batch2`（只读留存，不修改）。  
> **执行规范**：严格遵循 [`docs/agent-workflow.md`](agent-workflow.md) 五步工程流与去 AI 味 `D01`–`D18` 自检。

### 9.0 第二批实时状态看板

| 目标 | 内容 | 当前状态 | 产物 / 验证 | 更新时间 |
| :---: | :--- | :---: | :--- | :--- |
| **目标 1** | Excel 无损导入工具（`openpyxl(read_only=True)` 直读，绕开 pandas/MarkItDown 条码精度坑） | **已完成** | [`tools/excel-importer/`](../tools/excel-importer/README.md)（35/35 自测全绿，默认关闭，`.venv` 仅 `2.04 MB`） | 2026-12-29 16:08 |
| **目标 2** | 纯 JS Markdown 摘要导出（`utils/export.js` + `pages/profile` 并列最小入口） | **已完成** | [`utils/export.js`](../utils/export.js)、[`pages/profile/profile.wxml`](../pages/profile/profile.wxml)、[`pages/profile/profile.js`](../pages/profile/profile.js)、[`scripts/verify-markdown-export.js`](../scripts/verify-markdown-export.js)（5/5 全绿，零新依赖） | 2026-12-29 16:12 |
| **验收** | 全量 `npm run verify` + 专项测试 + 样例输出留档 | **已完成** | 本文 §9.4（全量 8 组验收全部 PASS） | 2026-12-29 16:12 |

### 9.1 产品经理可行性与轻量规格卡（Step 1–2）

1. **目标 1 · Excel 无损导入（可行性：高，隔离落地）**
   - **选型对比与依赖审计**：
     - 对比候选：① `openpyxl==3.1.5`（MIT 协议，纯 Python + `et-xmlfile==2.0.0`，无 pandas/onnxruntime/numpy，体积极小且第一批已审源）；② Node 侧 `exceljs`（MIT，~25 MB+，会增大 `server/` 容器依赖面）；③ `xlsx`/SheetJS npm 旧版（存在长期未修复 CVE，不采用）。
     - **决策**：采用 **`openpyxl==3.1.5`（`read_only=True, data_only=True`）** 独立落地在 [`tools/excel-importer/`](../tools/excel-importer/README.md)（隔离 `.venv/`，**默认关闭 `MI_XLSX_IMPORT_ENABLED=0`**，不进小程序包，不污染 `server/Dockerfile` 512 MB Node 容器）。
   - **核心规格**：
     - 直读原始单元格类型与值：文本型 13 位条码（含前导 `0`）与精确整数型条码原样保留；**凡是浮点型（`float`）、科学计数法文本（`6.901235e+12`）或科学计数法格式单元格一律拦截告警并置空，绝不写入脏条码**；
     - 复用第一批安全护栏（仅 `.xlsx`、单文件 ≤ `5 MiB`、OOXML 解压 ≤ `25 MiB`、条目 ≤ `500`、防路径穿越、坏 ZIP 拒绝）；
     - 逐行错误隔离（缺品名、非法数量、非法日期、生产日期晚于到期日等仅写入 `errors[]`，不中断整批有效行）；
     - 输出可预览清单 `previewRows` + 错误行报告 `errors` + 告警 `warnings` + 对齐现有 `sql/20-multi-batch-and-nullable-expiry.sql` 的 **`create_stock_batches_atomic` RPC 载荷预览 `rpcPayloads`**（正式入库走既有 RPC，**不改 schema/RLS/JWT/数据契约**）。
   - **Out of Scope**：本批不直接连数据库自动写库，不改动 `server/Dockerfile` 或 `compose.family-test.yaml`。

2. **目标 2 · 纯 JS Markdown 摘要导出（可行性：高，零新依赖直落产品）**
   - **核心规格**：
     - 在 [`utils/export.js`](../utils/export.js) 增量新增纯函数 `buildFamilyMarkdown(snapshot, options)` 与 `buildFamilyExport(hid, 'markdown')`，零第三方依赖、纯 JS 拼接（直接复用 `utils/date.js`、`utils/constants.js`、`utils/stock-quantity.js`）；
     - 结构覆盖：① 用户当下处境概览（零编造数字，全按真实统计生成）；② **已过期与临期提醒**（独立成节，对齐既有药品/常规临期阈值与开封有效期口径）；③ **在库物品清单（按分类分组）**；④ **在库物品分布（按存放位置分组）**；⑤ **用药计划表**（含软删除药品历史名称映射，不含过敏档案与账号凭据）；
     - 完整 Markdown 特殊字符转义（`|`、`\`、`` ` ``、`*`、`_`、`[`、`]`、`<`、`>` 及换行清洗），防止破表与注入；
     - 在 `pages/profile/profile.wxml` 的「数据管理」分组内新增**并列行「导出 Markdown 摘要」**（保留原「导出数据」CSV/JSON 入口及行为 100% 不变），通过 `D01`–`D18` 自检。
   - **Out of Scope**：不改变既有 `format='json'` / `format='csv'` 返回结构、权限门禁及 `verify-codex-round2.js` 既有断言。

### 9.2 目标 1 落地记录与样例输出
- **状态**：**已完成（35/35 自测全通过，零 `pandas`/零 `markitdown`，默认关闭）**
- **依赖与体积实测**：仅锁死 `openpyxl==3.1.5`（MIT）+ 传递依赖 `et-xmlfile==2.0.0`（共 2 包），独立 `.venv` 磁盘占用 **`2.04 MB`**（相较 MarkItDown `188.3 MB` 缩减约 92 倍）。
- **核心验证覆盖**：
  - 文本型 13 位条码（`6901234567890`）、带前导零条码（`0012345678905`）、精确整数型条码（`6921168509256`）全部无损原样保留；
  - 四类脏条码（科学计数法文本 `6.901235e+12`、浮点单元格 `6901234567890.5`、科学计数法数字格式 `0.00E+00`、疑似截断的末尾 ≥5 个零数值 `6901235000000`）全部拦截置空并输出结构化告警；
  - 中文表头别名、5 种日期格式、`生产日期 + 保质期`（`+N-1` 口径）、空行与空单元格、3 行错误（缺品名、负数量+非法日历日期 `2026-02-30`、日期倒挂）隔离不中断整批、安全护栏（非 `.xlsx`/损坏 ZIP/超体积/ZIP 炸弹）与默认关闭回环 HTTP Sidecar 全部通过。
- **样例输出（对齐 SQL 20 `create_stock_batches_atomic` RPC 载荷预览）**：
  ```json
  {
    "rpc": "create_stock_batches_atomic",
    "p_request_id": null,
    "p_item": {
      "household_id": null,
      "name": "纯牛奶",
      "category": "food",
      "unit": "盒",
      "brand": "示例牧场",
      "spec": "250ml",
      "barcode": "6901234567890",
      "low_stock_threshold": 0,
      "pao_days": 0
    },
    "p_batches": [
      { "expiry_date": "2027-06-18", "production_date": "2026-12-20", "quantity": 6, "unit": "盒", "location_id": null, "_locationName": "冰箱冷藏", "_source": "日常库存!R2" },
      { "expiry_date": "2027-06-23", "production_date": "2026-12-25", "quantity": 4, "unit": "盒", "location_id": null, "_locationName": "厨房储物柜", "_source": "日常库存!R3" }
    ]
  }
  ```

### 9.3 目标 2 落地记录、D01–D18 自检与样例输出
- **状态**：**已完成（5/5 专项自测全通过，零外部依赖，既有 CSV/JSON 行为 100% 未改）**
- **产物**：
  - [`utils/export.js`](../utils/export.js)：新增纯函数 `escapeMdCell`、`buildFamilyMarkdown` 与 `buildFamilyExport(hid, 'markdown', options)`；仅读取 `items`/`batches`/`locations`/`medication_plans`/`members` 五张共享表（不读过敏档案与操作流水），复用 `utils/date.js`、`utils/constants.js`、`utils/stock-quantity.js`。
  - [`pages/profile/profile.wxml`](../pages/profile/profile.wxml) & [`pages/profile/profile.js`](../pages/profile/profile.js)：在「数据管理」分组内与原「导出数据」并列新增 1 行「导出 Markdown 摘要」，带隐私确认弹层与 `.md` 文件分享/重分享，不改原 `chooseexport` 与 `verify-codex-round2.js` 断言。
  - [`scripts/verify-markdown-export.js`](../scripts/verify-markdown-export.js)：覆盖空库存与空计划、临期/过期（含药品 90 天与开封 `pao_days`）、分类与位置分组、用药计划表、特殊字符转义与表列完整性、以及 `profile.js` 入口接线。
- **去 AI 味 `D01`–`D18` 自检**：
  - `D01/D04/D06`：直接复用 `.settings-group` 内既有 `.setting-row.setting-button`，零新建卡片、零框套框、零圆角漂移；
  - `D07/D09/D10`：零 Emoji、零装饰小 Badge、零冗余副段说明；
  - `D12/D13/D14`：文案直写用户当下处境与真实统计（零编造数字），保留 `hover-class="row-hover"` 与禁用/加载态；
  - `D16/D17`：复用 `doExport` 三态分享结果与异常提示，自动继承深浅双色与关怀大字（`min-height: 104rpx`）样式；
  - `D18`：已过静态、路由矩阵、Codex Round 2 与 56 态对比度检查（真机/模拟器新截图留为未验项）。
- **Markdown 导出样例片段（2026-12-29 合成家庭实跑输出）**：
  ```markdown
  # 小咪掌家记 · 家庭库存与用药摘要（示例小家）

  导出日期：2026-12-29

  当前在库 4 种物品（4 个有效批次）；其中已过期 1 项、即将到期 2 项，进行中的用药计划 1 条。已过期物品请优先核对处理，避免误食或误用。

  ## 一、已过期与临期提醒

  ### 已过期（1 项）

  | 物品 | 分类 | 数量 | 存放位置 | 到期日 | 状态 |
  | --- | --- | --- | --- | --- | --- |
  | 全麦吐司 | 食品 | 1 袋 | 冰箱冷藏 | 2026-12-27 | 已过期 2 天 |

  ### 即将到期（2 项）

  | 物品 | 分类 | 数量 | 存放位置 | 到期日 | 剩余 |
  | --- | --- | --- | --- | --- | --- |
  | 巴氏鲜牛奶 | 食品 | 1 瓶 | 冰箱冷藏 | 2026-12-30 | 1 天后到期 |
  | 布洛芬缓释胶囊 | 药品 | 2 盒 | 客厅药箱 | 2027-01-28 | 30 天后到期 |

  ## 四、用药计划

  | 药品名称 | 服药人 | 规格 / 剂量 | 频次 | 服药时间 | 疗程 | 状态 |
  | --- | --- | --- | --- | --- | --- | --- |
  | 布洛芬缓释胶囊 | 妈妈 | 0.3g · 1粒 | 每天 | 08:00 / 20:00 | 2026-12-28 至 2027-01-05 | 进行中 |
  ```

### 9.4 第二批验收结果（2026-12-29 实跑）

| 验证项 | 命令 | 实测结果 | 耗时 |
| :--- | :--- | :--- | ---: |
| **Excel 无损导入专项** | `tools/excel-importer/.venv/Scripts/python.exe tools/excel-importer/test_importer.py` | **PASS 35/35**（13 位条码与前导零原样保留、四类科学计数法/浮点拦截、错误行隔离、SQL 20 RPC 分组、安全护栏、默认关闭 Sidecar） | <2s |
| **Markdown 摘要导出专项** | `node scripts/verify-markdown-export.js` | **PASS 5/5**（空库存、过期/临期分级、分类/位置分组、用药表、特殊字符转义与表格列数完整性、Profile 入口接线） | <1s |
| **全量主回归** | `npm run verify` | **PASS**（静态全绿、`server` `tsc` 通过、路由矩阵自动校验 `exportmarkdown` 绑定、50/50 家庭接线、47/47 CSV 自测、6/6 加密往返） | 8.30s |
| **Codex Round 2 行为回归** | `node scripts/verify-codex-round2.js` | **PASS**（`P0-01..06`、`P1-02/04/05`、`P2-01/02`，既有导出文案断言无回归） | 0.16s |
| **V3.1 录入与识图专项** | `node scripts/verify-v31-intake.js` | **PASS** | 0.27s |
| **微信用药提醒专项** | `node scripts/verify-medication-reminder.mjs` | **PASS** | 0.44s |
| **公开发布门禁（打包边界）** | `node scripts/verify-public-release-gates.mjs` | **PASS 6/6**（`build-mini.mjs release` 不含 `tools/`） | 1.29s |
| **56 态矩阵与关怀对比度** | `node scripts/verify-56-matrix.js` | **PASS**（56/56 路由模式 + 15/15 关怀对比度 ≥ `7:1`） | 0.13s |

### 第二批红线自查确认
- 数据契约（`docs/data-contract.md`）、数据库 schema、`sql/`、`server/src/`、RLS、JWT、`.env`、密钥、两份备份目录（`before-github50` 与 `before-batch2`）：**零改动**。
- 第三方依赖：仅在隔离目录 `tools/excel-importer/.venv/` 锁版本安装 `openpyxl==3.1.5`（MIT，2 包共 `2.04 MB`），小程序侧与 `server/` **零新增依赖**。
- Git 提交 / 推送：**未执行**。
