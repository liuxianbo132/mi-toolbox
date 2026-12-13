import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHmac, createPrivateKey, randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const port = 54443
let material
try {
  material = JSON.parse(readFileSync(0, 'utf8').trim())
} catch {
  throw new Error('Unable to decode transient TLS material')
}
const cert = new X509Certificate(Buffer.from(material.der, 'base64'))

if (process.argv.includes('--proxy')) {
  https.createServer({
    cert: cert.toString(),
    key: createPrivateKey({ key: material.jwk, format: 'jwk' }).export({ type: 'pkcs8', format: 'pem' }),
    minVersion: 'TLSv1.2',
  }, (request, response) => {
    // The upstream is fixed. The harness is published on the Windows loopback only.
    const upstream = http.request({
      hostname: 'api', port: 3000, method: request.method, path: request.url,
      headers: { ...request.headers, host: 'api' },
      timeout: 12000,
    }, result => {
      response.writeHead(result.statusCode, result.headers)
      result.pipe(response)
    })
    upstream.on('timeout', () => upstream.destroy())
    upstream.on('error', () => response.writeHead(502).end())
    request.pipe(upstream)
  }).listen(port, '0.0.0.0', () => console.log('tls listening'))
} else {
  await verify()
}

async function verify() {
  const repo = fileURLToPath(new URL('../../', import.meta.url))
  const override = fileURLToPath(new URL('compose.local.yaml', import.meta.url))
  const project = 'mi-phase-b-e4f9a7a9-' + randomUUID().slice(0, 8)
  const env = { ...process.env, COMPOSE_PROJECT_NAME: project, COMPOSE_DISABLE_ENV_FILE: '1',
    COMPOSE_PROFILES: '', MI_COMPOSE_DEV_LOGIN: '0', MI_COMPOSE_API_PORT: '53182',
    PHASE_B_SCRIPT_PATH: fileURLToPath(import.meta.url),
  }
  for (const key of ['MI_DB_PASSWORD', 'MI_REST_PASSWORD', 'MI_JOBS_PASSWORD', 'MI_JWT_SECRET']) {
    env[key] = randomBytes(32).toString('hex')
  }
  const composeArgs = ['compose', '-p', project, '-f', 'compose.yaml', '-f', override]
  function docker(args) {
    const result = spawnSync('docker', args, { cwd: repo, env, encoding: 'utf8', timeout: 120000 })
    assert.equal(result.status, 0, 'Docker command failed: ' + args.slice(0, 2).join(' '))
    return result.stdout.trim()
  }
  const compose = (...args) => docker([...composeArgs, ...args])
  const start = (...args) => compose('up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '90', ...args)
  function request(path, options = {}) {
    const { trusted = true, servername = 'localhost', tlsVersion, method = 'GET', token, body } = options
    return new Promise((resolve, reject) => {
      const client = https.request({
        hostname: '127.0.0.1', port, servername, path, method, agent: false,
        ca: trusted ? cert.toString() : undefined, minVersion: tlsVersion, maxVersion: tlsVersion,
        timeout: 15000, headers: {
          ...(token && { authorization: 'Bearer ' + token }),
          ...(body && { 'content-type': 'application/json' }),
        },
      }, response => {
        const socket = response.socket
        const tls = { protocol: socket.getProtocol(), authorized: socket.authorized, cipher: socket.getCipher().name }
        let raw = ''
        response.setEncoding('utf8').on('data', chunk => { raw += chunk })
        response.on('end', () => resolve({ status: response.statusCode, tls, data: raw ? JSON.parse(raw) : null }))
      })
      client.on('timeout', () => client.destroy(new Error('HTTPS timeout')))
      client.on('error', reject)
      client.end(body ? JSON.stringify(body) : undefined)
    })
  }
  async function httpStatus(label, path, expected, options) {
    const result = await request(path, options)
    assert.equal(result.status, expected, label)
    assert.equal(result.tls.authorized, true, label)
    console.log('PASS', label, 'HTTP', result.status)
    return result.data
  }
  const login = account => ({ method: 'POST', body: { account } })

  console.log('Start:', new Date().toISOString(), 'Node:', process.version, 'project:', project)
  const image = docker(['image', 'inspect', '--format', '{{.Id}}', 'mi-phase-a-28f8e42e-b-local-api:latest'])
  assert.equal(image, 'sha256:5827b1e23e21ea5bdce8bba6e3e412a2bef7fa6fe2c631651490d6b7fe0e5a6a')
  console.log('Phase A local image:', image)
  for (const [resource, filters] of [
    ['ps', ['-a']], ['network', ['ls']], ['volume', ['ls']],
  ]) {
    assert.equal(docker([resource, ...filters, '-q', '--filter', 'label=com.docker.compose.project=' + project]), '')
  }
  const guard = net.createServer().listen(port, '127.0.0.1')
  await once(guard, 'listening')
  await new Promise(resolve => guard.close(resolve))
  let proxy
  try {
    start()
    const layout = compose('ps', '-a', '--format', '{{.Service}} {{.State}} {{.Ports}}')
    console.log(layout)
    const internal = docker(['network', 'inspect', '--format', '{{.Internal}}', project + '_default'])
    assert.equal(internal, 'true')
    for (const service of ['api', 'rest', 'db']) {
      const id = compose('ps', '-q', service)
      const inspect = docker(['inspect', '--format',
        '{{range $name, $network := .NetworkSettings.Networks}}{{$name}} {{end}}|{{json .HostConfig.PortBindings}}', id])
      const [networks, bindings] = inspect.split('|')
      assert.deepEqual(networks.trim().split(' '), [project + '_default'])
      assert.equal(Object.keys(JSON.parse(bindings) || {}).length, 0)
      console.log('PASS private network and no host port', service)
    }
    const tlsId = compose('ps', '-q', 'tls')
    const published = JSON.parse(docker(['inspect', '--format', '{{json .HostConfig.PortBindings}}', tlsId]))
    assert.deepEqual(published, { '54443/tcp': [{ HostIp: '127.0.0.1', HostPort: '54443' }] })
    const dbId = compose('ps', '-q', 'db')
    const volume = docker(['inspect', '--format', '{{range .Mounts}}{{.Name}} {{.Destination}}{{end}}', dbId])
    assert.equal(volume, project + '_pgdata /var/lib/postgresql/data')
    console.log('PASS only TLS published on loopback. Fixture volume:', volume)
    proxy = spawn('docker', [...composeArgs, 'exec', '-T', 'tls', 'node', '/probe.mjs', '--proxy'], { cwd: repo, env })
    const startupErrors = new Set()
    proxy.stderr.on('data', chunk => {
      for (const code of chunk.toString().match(/\b(?:ERR_[A-Z_]+|EACCES|EAGAIN|ENOENT|EPIPE)\b/g) || []) startupErrors.add(code)
    })
    proxy.stdin.end(JSON.stringify(material))
    await Promise.race([
      once(proxy.stdout, 'data').then(([chunk]) => assert.equal(chunk.toString().trim(), 'tls listening')),
      once(proxy, 'close').then(([code]) => assert.fail('TLS proxy exited before starting: ' + [code, ...startupErrors].join(' '))),
      new Promise((_, reject) => setTimeout(() => reject(new Error('TLS proxy start timeout')), 12000).unref()),
    ])
    console.log('Certificate:', cert.subject, cert.subjectAltName, cert.validFrom, cert.validTo, cert.fingerprint256)
    for (const protocol of ['TLSv1.2', 'TLSv1.3']) {
      const result = await request('/health', { tlsVersion: protocol })
      assert.deepEqual(result.data, { ready: true })
      assert.equal(result.status, 200)
      assert.equal(result.tls.protocol, protocol)
      assert.equal(result.tls.authorized, true)
      console.log('PASS HTTPS /health HTTP 200', protocol, result.tls.cipher, JSON.stringify(result.data))
    }
    await assert.rejects(request('/health', { trusted: false }), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })
    await assert.rejects(request('/health', { servername: 'wrong.invalid' }), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' })
    console.log('PASS default trust rejects self-signed leaf; wrong hostname rejected even with explicit trust')
    const ready = compose('exec', '-T', 'api', 'node', '-e',
      'fetch("http://rest:3001/ready").then(r=>{console.log(r.status);if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))')
    assert.equal(ready, '200')
    console.log('PASS internal PostgREST /ready HTTP', ready)
    await httpStatus('external /ready blocked', '/ready', 404)
    await httpStatus('development login initially disabled', '/auth/development', 404, login('a'))

    env.MI_COMPOSE_DEV_LOGIN = '1'
    start('--no-deps', 'api')
    await httpStatus('no JWT', '/data/items', 401)
    await httpStatus('invalid JWT', '/data/items', 401, { token: 'invalid' })
    function signed(aud, exp) {
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
      const payload = encode({ alg: 'HS256', typ: 'JWT' }) + '.' +
        encode({ sub: 'mi-local-a', role: 'authenticated', aud, exp })
      return payload + '.' + createHmac('sha256', env.MI_JWT_SECRET).update(payload).digest('base64url')
    }
    const now = Math.floor(Date.now() / 1000)
    await httpStatus('valid signature, expired JWT', '/data/items', 401, { token: signed('mi-toolbox-local', now - 60) })
    await httpStatus('valid signature, wrong audience', '/data/items', 401, { token: signed('mi-toolbox-phase-b-other', now + 600) })
    const a = (await httpStatus('synthetic login A', '/auth/development', 200, login('a'))).accessToken
    const b = (await httpStatus('synthetic login B', '/auth/development', 200, login('b'))).accessToken
    const memberships = token => request('/data/members?select=household_id', { token })
    const ma = await memberships(a)
    const mb = await memberships(b)
    assert.equal(ma.status, 200)
    assert.equal(mb.status, 200)
    assert.equal(ma.data.length, 1)
    assert.equal(mb.data.length, 1)
    assert.notEqual(ma.data[0].household_id, mb.data[0].household_id)
    console.log('PASS separate synthetic households A and B')
    const intake = {
      p_request_id: randomUUID(),
      p_item: { household_id: ma.data[0].household_id, name: 'Phase B TLS fixture', category: 'medicine', unit: 'unit' },
      p_first_batch: { quantity: 4, unit: 'unit', expiry_date: '2030-12-31', status: 'active' },
    }
    const intakePath = '/data/rpc/create_stock_atomic'
    const created = await httpStatus('A creates stock and first batch', intakePath, 200, { method: 'POST', token: a, body: intake })
    assert.equal(created.ok, true)
    const item = '/data/items?select=id&id=eq.' + created.item_id
    const batch = '/data/batches?select=quantity&id=eq.' + created.batch_id
    assert.deepEqual(await httpStatus('B cannot see A item', item, 200, { token: b }), [])
    assert.deepEqual(await httpStatus('B cannot alter A batch', batch, 200, {
      method: 'PATCH', token: b, body: { quantity: 1 },
    }), [])
    assert.equal((await httpStatus('B cannot create stock in A household', intakePath, 200, {
      method: 'POST', token: b, body: { ...intake, p_request_id: randomUUID() },
    })).ok, false)
    assert.equal((await httpStatus('A still sees its item', item, 200, { token: a })).length, 1)
    assert.equal(Number((await httpStatus('A batch remains at 4', batch, 200, { token: a }))[0].quantity), 4)
    env.MI_COMPOSE_DEV_LOGIN = '0'
    start('--no-deps', 'api')
    await httpStatus('development login disabled again', '/auth/development', 404, login('a'))
  } finally {
    proxy?.kill()
    compose('stop')
    console.log(compose('ps', '-a', '--format', '{{.Service}} {{.State}}'))
    console.log('Stopped:', new Date().toISOString(), 'project:', project, '(volume retained)')
  }
}
