#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildReviewPrompt, runCodexReview } from './adapters/codex-reviewer.mjs'
import { runCommandAsync, runTestSuite } from './adapters/test-runner.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function parseArgs(argv) {
  const cmd = argv[2] || 'status'
  const opts = { config: path.join(__dirname, 'mi-toolbox.config.json') }
  for (let i = 3; i < argv.length; i++) {
    if (argv[i] === '--config' && argv[i + 1]) {
      opts.config = path.resolve(process.cwd(), argv[++i])
    } else if (argv[i] === '--review-report' && argv[i + 1]) {
      opts.reviewReport = argv[++i]
    }
  }
  return { cmd, opts }
}

function loadConfig(configPath, overrides = {}) {
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'))
  const baseDir = path.dirname(configPath)
  const resolveRel = (p) => (p ? path.resolve(baseDir, p) : '')
  return {
    ...raw,
    repoDir: resolveRel(raw.repoDir || '..'),
    evidenceDir: resolveRel(raw.evidenceDir),
    reviewReportPath: overrides.reviewReport ? path.resolve(overrides.reviewReport) : resolveRel(raw.reviewReportPath),
    archiveDir: resolveRel(raw.archiveDir || './archive'),
    stateDir: resolveRel(raw.stateDir || './.state'),
    maxRounds: Number(raw.maxRounds) || 3,
    testCommands: Array.isArray(raw.testCommands) ? raw.testCommands : [],
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function stateFilePath(cfg) {
  return path.join(cfg.stateDir, 'current-run.json')
}

function stopFlagPath(cfg) {
  return path.join(cfg.stateDir, 'STOP')
}

function saveState(cfg, state) {
  ensureDir(cfg.stateDir)
  state.updatedAt = new Date().toISOString()
  fs.writeFileSync(stateFilePath(cfg), JSON.stringify(state, null, 2), 'utf8')
}

function loadState(cfg) {
  const file = stateFilePath(cfg)
  if (!fs.existsSync(file)) return null
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function shouldStop(cfg) {
  return fs.existsSync(stopFlagPath(cfg))
}

function makeRunId() {
  return 'run-' + new Date().toISOString().replace(/[:.]/g, '-')
}

function writeTestMarkdown(results, filePath) {
  const lines = ['# 自动化测试报告', '', `生成时间: ${new Date().toISOString()}`, '']
  for (const r of results) {
    lines.push(`## 命令: \`${r.command}\``)
    lines.push(`- 结果: ${r.passed ? 'PASS' : 'FAIL'} (exit ${r.exitCode})`)
    lines.push(`- 时间: ${r.startedAt} -> ${r.finishedAt}`)
    lines.push('', '### 输出', '```text', (r.stdout + (r.stderr ? '\n' + r.stderr : '')).trim().slice(-6000), '```', '')
  }
  fs.writeFileSync(filePath, lines.join('\n'), 'utf8')
}

async function runPipeline(cfg, state, reviewOnly = false) {
  const runDir = path.join(cfg.archiveDir, state.runId)
  ensureDir(runDir)

  while (state.round <= cfg.maxRounds) {
    if (shouldStop(cfg)) {
      state.status = 'STOPPED'
      saveState(cfg, state)
      console.log(`[engine] Stop flag detected. Run ${state.runId} paused at round ${state.round}.`)
      return state
    }

    const roundDir = path.join(runDir, `round-${state.round}`)
    ensureDir(roundDir)
    const entry = state.rounds.find((r) => r.round === state.round) || {
      round: state.round,
      stage: 'DISPATCH',
      startedAt: new Date().toISOString(),
    }
    if (!state.rounds.includes(entry)) state.rounds.push(entry)

    // Stage 1: Developer dispatch (optional command; skipped in review-only or already completed)
    if (!reviewOnly && entry.stage === 'DISPATCH') {
      state.status = 'DEVELOPING'
      saveState(cfg, state)
      if (cfg.developer && cfg.developer.mode === 'command' && cfg.developer.command) {
        console.log(`[engine] Round ${state.round}: running developer command...`)
        const devRes = await runCommandAsync(cfg.developer.command, cfg.repoDir, 600000)
        fs.writeFileSync(path.join(roundDir, 'dev-log.txt'), devRes.stdout + '\n' + devRes.stderr, 'utf8')
        entry.devExitCode = devRes.exitCode
      } else {
        entry.devExitCode = 0
        entry.devNote = 'No external developer command configured; reviewing current workspace diff.'
      }
      entry.stage = 'TEST'
      saveState(cfg, state)
    }

    // Stage 2: Automated tests
    const testReportPath = path.join(roundDir, 'test-report.md')
    if (entry.stage === 'TEST' || reviewOnly) {
      state.status = 'TESTING'
      saveState(cfg, state)
      console.log(`[engine] Round ${state.round}: running automated tests...`)
      const suite = await runTestSuite(cfg.testCommands, cfg.repoDir)
      writeTestMarkdown(suite.results, testReportPath)
      entry.testsPassed = suite.allPassed
      entry.testReportPath = testReportPath
      entry.stage = 'DIFF'
      saveState(cfg, state)
    }

    // Stage 3: Capture git diff
    const diffPath = path.join(roundDir, 'git-diff.patch')
    if (entry.stage === 'DIFF' || reviewOnly) {
      const diffRes = await runCommandAsync('git diff --stat && echo "---DIFF---" && git diff', cfg.repoDir, 30000)
      const statusRes = await runCommandAsync('git status --short', cfg.repoDir, 15000)
      fs.writeFileSync(diffPath, `# git status --short\n${statusRes.stdout}\n# git diff\n${diffRes.stdout}`, 'utf8')
      entry.diffPath = diffPath
      entry.stage = 'REVIEW'
      saveState(cfg, state)
    }

    // Stage 4: Independent Codex review
    const reviewOutPath = path.join(roundDir, 'codex-review.md')
    state.status = 'REVIEWING'
    saveState(cfg, state)
    console.log(`[engine] Round ${state.round}: invoking Codex independent reviewer (read-only)...`)
    const prompt = buildReviewPrompt({
      projectName: cfg.projectName,
      round: state.round,
      maxRounds: cfg.maxRounds,
      repoDir: cfg.repoDir,
      diffPath,
      testReportPath,
      evidenceDir: cfg.evidenceDir && fs.existsSync(cfg.evidenceDir) ? cfg.evidenceDir : '',
      reviewReportPath: cfg.reviewReportPath && fs.existsSync(cfg.reviewReportPath) ? cfg.reviewReportPath : '',
      feedbackContext: state.lastFeedback || '',
    })
    fs.writeFileSync(path.join(roundDir, 'codex-prompt.md'), prompt, 'utf8')
    const reviewRes = await runCodexReview({
      codexPath: cfg.reviewer && cfg.reviewer.codexPath,
      repoDir: cfg.repoDir,
      prompt,
      outputFile: reviewOutPath,
      timeoutMs: (cfg.reviewer && cfg.reviewer.timeoutMs) || 300000,
      model: cfg.reviewer && cfg.reviewer.model,
    })

    entry.verdict = reviewRes.verdict
    entry.reviewReportPath = reviewOutPath
    entry.reviewExitCode = reviewRes.code
    entry.finishedAt = new Date().toISOString()
    entry.stage = 'DONE'
    state.lastVerdict = reviewRes.verdict
    state.lastReviewReport = reviewOutPath

    if (reviewRes.verdict === 'PASS') {
      state.status = 'PASSED'
      saveState(cfg, state)
      console.log(`[engine] Round ${state.round}: PASS. Archived to ${roundDir}`)
      return state
    }

    if (reviewRes.verdict === 'BLOCKED') {
      state.status = 'BLOCKED'
      state.lastFeedback = reviewRes.stderr || reviewRes.reportText
      saveState(cfg, state)
      console.log(`[engine] Round ${state.round}: BLOCKED. Details at ${reviewOutPath}`)
      return state
    }

    // CHANGES_REQUIRED
    state.lastFeedback = `Round ${state.round} returned CHANGES_REQUIRED. Review report: ${reviewOutPath}`
    if (reviewOnly || !(cfg.developer && cfg.developer.mode === 'command' && cfg.developer.command)) {
      state.status = 'CHANGES_REQUIRED'
      saveState(cfg, state)
      console.log(`[engine] Round ${state.round}: CHANGES_REQUIRED. Report saved to ${reviewOutPath}`)
      return state
    }

    state.round += 1
    saveState(cfg, state)
  }

  state.status = 'MAX_ROUNDS_EXHAUSTED'
  saveState(cfg, state)
  console.log(`[engine] Max rounds (${cfg.maxRounds}) reached without PASS.`)
  return state
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv)
  const cfg = loadConfig(opts.config, opts)

  if (cmd === 'stop') {
    ensureDir(cfg.stateDir)
    fs.writeFileSync(stopFlagPath(cfg), new Date().toISOString(), 'utf8')
    console.log(`[engine] Stop flag written: ${stopFlagPath(cfg)}`)
    return
  }

  if (cmd === 'status') {
    const state = loadState(cfg)
    if (!state) {
      console.log('[engine] No active or previous run found.')
      return
    }
    console.log(JSON.stringify(state, null, 2))
    return
  }

  if (fs.existsSync(stopFlagPath(cfg))) fs.unlinkSync(stopFlagPath(cfg))

  if (cmd === 'resume') {
    const state = loadState(cfg)
    if (!state) {
      console.error('[engine] No saved state to resume. Run "start" first.')
      process.exitCode = 1
      return
    }
    await runPipeline(cfg, state, false)
    return
  }

  const runId = makeRunId()
  const state = {
    runId,
    projectName: cfg.projectName,
    status: 'INIT',
    round: 1,
    maxRounds: cfg.maxRounds,
    startedAt: new Date().toISOString(),
    rounds: [],
    lastVerdict: '',
    lastReviewReport: '',
    lastFeedback: '',
  }
  saveState(cfg, state)
  await runPipeline(cfg, state, cmd === 'review-only')
}

main().catch((err) => {
  console.error('[engine] Fatal error:', err)
  process.exitCode = 1
})
