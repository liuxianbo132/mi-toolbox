import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const KNOWN_CODEX_PATHS = [
  'codex',
  path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin', 'd4f3af0af09861c7', 'codex.exe'),
  path.join(process.env.USERPROFILE || '', '.codex', '.sandbox-bin', 'codex.exe'),
]

export function resolveCodexBinary(configuredPath) {
  if (configuredPath && fs.existsSync(configuredPath)) return configuredPath
  for (const candidate of KNOWN_CODEX_PATHS) {
    if (candidate === 'codex') continue
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  const binRoot = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin')
  if (fs.existsSync(binRoot)) {
    for (const entry of fs.readdirSync(binRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const exe = path.join(binRoot, entry.name, 'codex.exe')
      if (fs.existsSync(exe)) return exe
    }
  }
  return 'codex'
}

export function buildReviewPrompt({ projectName, round, maxRounds, repoDir, diffPath, testReportPath, evidenceDir, reviewReportPath, feedbackContext }) {
  const parts = [
    `你是独立代码与用户体验审查员（Codex），正在审查「${projectName}」（第 ${round}/${maxRounds} 轮）。`,
    `请从真实用户角度进行独立审查，覆盖：普通家庭成员、长辈、家庭管理员、低视力用户。`,
    `你必须直接读取仓库实际源代码、Git Diff、自动化测试结果、证据文件与原始审查报告，不得仅凭开发自述或 PASS 数量判定合格。`,
    '',
    `## 输入路径`,
    `- 仓库目录: ${repoDir}`,
    `- Git Diff 文件: ${diffPath}`,
    `- 自动化测试报告: ${testReportPath}`,
    evidenceDir ? `- 界面截图与证据目录: ${evidenceDir}` : `- 界面截图与证据目录: (未指定)`,
    reviewReportPath ? `- 原始体验复审报告: ${reviewReportPath}` : `- 原始体验复审报告: (未指定)`,
    feedbackContext ? `\n## 上轮退回背景\n${feedbackContext}\n` : '',
    `## 审查输出要求`,
    `1. 按「问题位置/表现 — 用户影响 — 优化建议 — 优先级(P0/P1/P2) — 验收依据」逐条列出发现。`,
    `2. 核查：P0 安全与业务正确性（过敏核对、用药记录防错/防重、提醒真实状态、权限与数据安全）、长辈关怀模式体验（三态入口、信息架构、高对比、触控区域、非颜色/非震动反馈）、浅色/深色/关怀 56 组合覆盖情况、异常/弱网反馈。`,
    `3. 禁止凭空虚构测试结果或未查看的截图结论；未核实的项目明确标注「待实测」。`,
    `4. 报告末尾必须给出明确机器可读结论行，格式严格为以下之一：`,
    `   VERDICT: PASS`,
    `   VERDICT: CHANGES_REQUIRED`,
    `   VERDICT: BLOCKED`,
  ]
  return parts.join('\n')
}

export function parseVerdict(markdown) {
  const m = markdown.match(/VERDICT:\s*(PASS|CHANGES_REQUIRED|BLOCKED)/i)
  return m ? m[1].toUpperCase() : 'CHANGES_REQUIRED'
}

export function runCodexReview({ codexPath, repoDir, prompt, outputFile, timeoutMs = 300000, model }) {
  const bin = resolveCodexBinary(codexPath)
  const args = [
    'exec',
    '-s', 'read-only',
    '--skip-git-repo-check',
    '-C', repoDir,
    '-o', outputFile,
  ]
  if (model) args.push('-m', model)
  args.push('-')

  return new Promise((resolve) => {
    const child = execFile(
      bin,
      args,
      { cwd: repoDir, timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const reportExists = fs.existsSync(outputFile)
        const reportText = reportExists ? fs.readFileSync(outputFile, 'utf8') : ''
        if (err && !reportExists) {
          resolve({
            ok: false,
            binary: bin,
            code: err.code || 1,
            verdict: 'BLOCKED',
            stdout: String(stdout || '').slice(-4000),
            stderr: String(stderr || err.message || '').slice(-4000),
            reportPath: outputFile,
            reportText: '',
          })
          return
        }
        resolve({
          ok: true,
          binary: bin,
          code: err ? err.code || 1 : 0,
          verdict: parseVerdict(reportText || stdout),
          stdout: String(stdout || '').slice(-4000),
          stderr: String(stderr || '').slice(-4000),
          reportPath: outputFile,
          reportText,
        })
      }
    )
    if (child.stdin) {
      child.stdin.write(prompt, 'utf8')
      child.stdin.end()
    }
  })
}
