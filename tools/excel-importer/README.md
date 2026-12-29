# Excel 无损导入工具（mi-toolbox 独立隔离原型）

> **设计目的**：绕开第一批实测发现的 MarkItDown/pandas 浮点科学计数法丢码坑（`6901234567890` → `6.901235e+12`），直接使用 `openpyxl(read_only=True, data_only=True)` 无损读取原始单元格类型与文本。  
> **严格隔离**：位于 `tools/excel-importer/`，**不进微信小程序包**（`scripts/build-mini.mjs` 白名单与 `project.config.json` `packOptions.ignore` 双重排除），**默认关闭（`MI_XLSX_IMPORT_ENABLED=0`）**，**不改数据契约、schema、RLS 或 JWT**。

## 1. 依赖审计与体量

- 仅依赖 **`openpyxl==3.1.5`**（MIT 许可证，仅拉入纯 Python `et-xmlfile==2.0.0`，共 2 个包）。
- **零 `pandas`、零 `markitdown`、零 `numpy`、零 `onnxruntime`**，体量约为 MarkItDown 原型环境（188.3 MB）的极小零头。

## 2. 核心能力与安全护栏

- **条码无损保留与脏码拦截**：
  - 文本型 13 位条码（含前导 `0`）与精确整数型条码原样保留；
  - 浮点型（`float`）、科学计数法文本（`6.901235e+12`）及科学计数法格式单元格一律拦截置空并输出告警，绝不写入脏条码。
- **输入防线**：仅放行 `.xlsx`；文件大小上限 `5 MiB`；打开工作簿前校验 ZIP 合法性、解压后总大小 `≤ 25 MiB`、条目数 `≤ 500`、禁止路径穿越。
- **错误行隔离**：缺品名、非法数量、非法日期、生产日期晚于到期日等仅写入 `errors[]`，绝不中断整批有效行解析。
- **对齐既有入库契约**：输出 `previewRows` 与按 SQL 20 `create_stock_batches_atomic(p_request_id, p_item, p_batches)` 分组好的 `rpcPayloads`（单物品最多 20 批次自动分片）；正式入库需人工预览确认后，由已鉴权客户端填入 `household_id`、`location_id` 与幂等 UUID 并调用既有 RPC。

## 3. 安装与运行

```powershell
# 1. 创建极简隔离虚拟环境并安装锁版本 openpyxl
uv venv tools/excel-importer/.venv --python 3.12
uv pip install --python tools/excel-importer/.venv/Scripts/python.exe -r tools/excel-importer/requirements.txt

# 2. 运行全量自测（覆盖 13 位条码、科学计数法拦截、空单元格、中文别名、日期格式、错误行隔离与安全护栏）
tools/excel-importer/.venv/Scripts/python.exe tools/excel-importer/test_importer.py

# 3. 命令行预览（默认关闭；需显式 MI_XLSX_IMPORT_ENABLED=1）
$env:MI_XLSX_IMPORT_ENABLED = "1"
tools/excel-importer/.venv/Scripts/python.exe tools/excel-importer/importer.py preview sample.xlsx
```
