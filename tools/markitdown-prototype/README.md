# MarkItDown 隔离原型（mi-toolbox 后端独立试跑）

> **边界声明**：本原型仅用于验证「家庭旧 Excel / Word 库存清单 → Markdown 与预览行」的纯离线解析可行性。  
> **不进微信小程序包**（`scripts/build-mini.mjs` 白名单与 `project.config.json` `packOptions.ignore` 双重排除），**不修改现有 `server/` Node 镜像、数据库 schema、RLS、JWT 或数据契约**，且**默认关闭（`MI_MARKITDOWN_ENABLED=0`）**。

## 1. 为什么采用独立隔离形态（不塞进现有 `server/`）

1. 现有 `server/` 运行在 `node:24-bookworm-slim`（`read_only: true`、`mem_limit: 512m`），无 Python 运行时。
2. 仅安装 `markitdown[xlsx,docx]==0.1.10` 就会拉入 26 个 Python 包（含 `pandas`、`numpy`、`magika`、`onnxruntime`、`lxml`、`openpyxl`、`mammoth`），显著增大镜像体积并存在 `512m` 内存 OOM 风险。
3. **接入定位实话**：
   - **适合场景（导入旧清单预解析）**：将历史 `.xlsx` / `.docx` 库存表离线转 Markdown + 结构化预览 JSON，由用户确认后走既有 `create_stock_batches_atomic` 或 CSV 导入链路，**零改数据契约**。
   - **不适合场景（数据导出升级）**：MarkItDown 方向为 Office/PDF → Markdown，而项目已有原生 `utils/export.js` 导出 JSON/CSV；若需导出 Markdown 清单，直接用 30 行原生 JS 拼接即可，绝不应为此引入 Python 服务。

## 2. 安全与隐私护栏

- **默认关闭**：未设置 `MI_MARKITDOWN_ENABLED=1` 时，CLI 与 HTTP Sidecar 一律拒绝转换（`MARKITDOWN_DISABLED` / HTTP `503`）。
- **纯离线零出网**：固定 `MarkItDown(enable_plugins=False)`，不传入 `llm_client` 与 `docintel_endpoint`，不触发外部网络请求。
- **输入防线**：后缀白名单仅限 `.xlsx` / `.docx` / `.csv`；单文件上限 `5 MiB`；OOXML 压缩包校验解压后总大小 `≤ 25 MiB`、条目数 `≤ 500`、禁止路径穿越（防 ZIP 炸弹）。
- **回环隔离**：可选 HTTP Sidecar 仅允许监听 `127.0.0.1` / `::1`，响应带 `Cache-Control: no-store`，不打印文件内容日志。

## 3. 安装与独立测试（仅项目内 `.venv`，不装全局）

```powershell
# 1. 创建隔离虚拟环境并安装锁版本依赖
uv venv tools/markitdown-prototype/.venv --python 3.12
uv pip install --python tools/markitdown-prototype/.venv/Scripts/python.exe -r tools/markitdown-prototype/requirements.txt

# 2. 运行全量自测（自动生成脱敏样例 Excel/Word，覆盖默认关闭、离线转换、安全护栏与回环 Sidecar）
tools/markitdown-prototype/.venv/Scripts/python.exe tools/markitdown-prototype/test_prototype.py
```

## 4. 手动命令行 / Sidecar 运行方式

```powershell
# 默认关闭态验证（预期返回 MARKITDOWN_DISABLED，退出码 2）
tools/markitdown-prototype/.venv/Scripts/python.exe tools/markitdown-prototype/converter.py convert sample.xlsx

# 显式开启单次转换（输出含 previewRows 的 JSON）
$env:MI_MARKITDOWN_ENABLED = "1"
tools/markitdown-prototype/.venv/Scripts/python.exe tools/markitdown-prototype/converter.py convert sample.xlsx --json

# 启动仅本机回环 HTTP Sidecar（默认 127.0.0.1:4190）
tools/markitdown-prototype/.venv/Scripts/python.exe tools/markitdown-prototype/converter.py serve --port 4190
```

## 5. 若未来正式立项的后端接入方案（不改现有契约）

1. 在独立 Docker Compose profile（例如 `profiles: ["doc-import"]`）新增可选 Python sidecar 容器，仅挂 `internal` 网络（**无外网、无端口发布、无数据库凭据、只读根文件系统 + 内存盘 `/tmp`**）。
2. Fastify `server/` 仅在同时配置 `MI_MARKITDOWN_ENABLED=1` 与 `MI_MARKITDOWN_SIDECAR_URL=http://doc-converter:4190` 时注册 `POST /import/preview-document`（复用现有 `authorize` JWT 校验与限流分组），把文件转发至内部 sidecar 换回 `previewRows` 返回前端供人工核对。
3. 核对确认后的真正入库继续复用现有 `create_stock_batches_atomic` RPC 与 RLS，**数据库表结构与权限模型零变更**。
