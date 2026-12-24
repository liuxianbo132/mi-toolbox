import { exec } from 'node:child_process'

export function runCommandAsync(command, cwd, timeoutMs = 120000) {
  const startedAt = new Date().toISOString()
  return new Promise((resolve) => {
    exec(
      command,
      { cwd, timeout: timeoutMs, maxBuffer: 15 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          command,
          startedAt,
          finishedAt: new Date().toISOString(),
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          passed: !err,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        })
      }
    )
  })
}

export async function runTestSuite(commands, cwd) {
  const results = []
  let allPassed = true
  for (const cmd of commands) {
    const res = await runCommandAsync(cmd, cwd)
    results.push(res)
    if (!res.passed) allPassed = false
  }
  return { allPassed, results }
}
