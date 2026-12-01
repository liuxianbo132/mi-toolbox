// Drive headless Chrome over CDP to (a) verify the cascade in a real CSS engine and
// (b) capture harness screenshots with an emulated color scheme.
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')

const DIR = 'd:/Code/Orca/workplaces/mi-toolbox/fix-dark-state-action/docs/evidence/2026-12-01-dark-state-action'
const PROFILE = 'C:/Users/Cl/AppData/Local/Temp/mi-dark-harness-cdp'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9333
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []

async function waitPort() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (r.ok) return await r.json()
    } catch (e) {}
    await sleep(250)
  }
  throw new Error('chrome did not expose CDP')
}

async function run(file, out, scheme) {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  }
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id
    pending.set(mid, res)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 360, deviceScaleFactor: 2, mobile: false })
  const emu = await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] })
  await send('Page.navigate', { url: 'file:///' + file.replace(/\\/g, '/') })
  await sleep(1000)
  const probe = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const btn = document.querySelector('.state-action');
      return {
        scheme: '${scheme}',
        matchesDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
        buttonBg: getComputedStyle(btn).backgroundColor,
        buttonColor: getComputedStyle(btn).color,
        pageBg: getComputedStyle(document.body).backgroundColor
      };
    })()`,
  })
  console.log(JSON.stringify(probe.result.result.value), 'emulationErr=', JSON.stringify(emu.error || null))
  results.push(probe.result.result.value)
  if (emu.error) throw new Error('color-scheme emulation rejected: ' + JSON.stringify(emu.error))
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
  ws.close()
}

;(async () => {
  const child = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank',
  ], { stdio: 'ignore' })
  try {
    await waitPort()
    await run(path.join(DIR, 'light-after.html'), path.join(DIR, 'light-after.png'), 'light')
    await run(path.join(DIR, 'dark-after.html'), path.join(DIR, 'dark-after.png'), 'dark')
    await run(path.join(DIR, 'dark-before.html'), path.join(DIR, 'dark-before.png'), 'dark')
    fs.writeFileSync(path.join(DIR, 'render-log.json'), JSON.stringify(results, null, 2) + '\n')
  } finally {
    child.kill()
  }
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1) })
