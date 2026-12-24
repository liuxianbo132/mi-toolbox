# 双 Agent 协同引擎（可复用于「御书房」）

独立、零外部依赖的 Node.js 双 Agent 调度引擎，用于编排：
- **开发/整改 Agent**（Antigravity 或任意配置命令）
- **独立审查 Agent**（本地 `codex.exe exec -s read-only`，复用已登录的 ChatGPT 会员，零额外付费 API）

本目录不引用小咪掌家记任何业务代码，后续可将整个 `agent-engine/` 目录直接复制到「御书房」项目并替换配置文件即可复用。

## 一键操作

```powershell
# 启动完整流水线（开发 → 测试 → Diff 采集 → Codex 独立审查 → 最多 3 轮）
.\start.ps1

# 仅执行测试 + Diff 采集 + Codex 独立审查
.\start.ps1 -ReviewOnly

# 写入安全停止标志（当前阶段结束后暂停）
.\stop.ps1

# 从断点恢复执行
.\resume.ps1

# 查看当前状态
node engine.mjs status --config mi-toolbox.config.json
```

## 复用到御书房

1. 复制 `agent-engine/` 目录到御书房仓库或独立目录。
2. 复制 `config.example.json` 为 `yushufang.config.json`，填写 `repoDir`、`testCommands`、`evidenceDir`、`developer.command`。
3. 运行 `node engine.mjs start --config yushufang.config.json`。
