import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const scratch = await mkdtemp(join(tmpdir(), 'skill-layer-package-'))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const home = join(scratch, 'home')
const install = join(scratch, 'install')
await mkdir(home)
let child

async function stop() {
  if (!child || child.exitCode !== null) return
  const exiting = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 7000)
  try {
    await exiting
  } finally {
    clearTimeout(timer)
  }
}

async function start() {
  const bin = join(install, 'node_modules/skill-layer/dist/server/cli.js')
  child = spawn(process.execPath, [bin, '--port', '0', '--no-open'], {
    cwd: scratch,
    env: { ...process.env, HOME: home, USERPROFILE: home },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(
      () => reject(new Error('Packaged launcher did not start.')),
      15_000,
    )
    child.stdout.on('data', (chunk) => {
      output += chunk
      const url = /Skill Layer: (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1]
      if (url) {
        clearTimeout(timer)
        resolve(url)
      }
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Launcher exited (${code}): ${output}`))
    })
  })
}

async function api(url, path, method = 'GET', body) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { 'X-Skill-Layer': '1', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 200, `${method} ${path}`)
  return response.json()
}

try {
  await run(npm, ['pack', '--pack-destination', scratch], {
    cwd: root,
    maxBuffer: 4_194_304,
  })
  const manifest = JSON.parse(
    await readFile(join(root, 'package.json'), 'utf8'),
  )
  const archive = join(
    scratch,
    `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`,
  )
  await run(
    npm,
    [
      'install',
      '--prefix',
      install,
      '--ignore-scripts',
      '--engine-strict',
      '--no-audit',
      '--no-fund',
      archive,
    ],
    { cwd: scratch, maxBuffer: 4_194_304 },
  )
  const help = await run(
    npm,
    ['exec', '--prefix', install, '--offline', '--', 'skill-layer', '--help'],
    { cwd: scratch },
  )
  assert.match(help.stdout, /skill-layer audit \[--project PATH/)
  const installedPackage = join(install, 'node_modules/skill-layer')
  const installedManifest = JSON.parse(
    await readFile(join(installedPackage, 'package.json'), 'utf8'),
  )
  assert.ok(installedManifest.dependencies.yaml)
  const notices = await readFile(
    join(installedPackage, 'build/audit/THIRD-PARTY-NOTICES.md'),
    'utf8',
  )
  for (const name of ['react', '@base-ui/react', 'lucide-react', 'scheduler'])
    assert.ok(notices.includes(name), `notice for ${name}`)
  assert.ok(notices.includes('Cole Bemis'), 'Feather-derived icon notice')
  const fontNotices = await readFile(
    join(installedPackage, 'build/audit/FONT-LICENSES.txt'),
    'utf8',
  )
  for (const name of [
    '@fontsource-variable/geist',
    '@fontsource-variable/geist-mono',
    'SIL OPEN FONT LICENSE',
  ])
    assert.ok(fontNotices.includes(name), `font notice for ${name}`)
  const busy = (await import('node:net')).createServer()
  await new Promise((resolve) => busy.listen(0, '127.0.0.1', resolve))
  const busyPort = String(busy.address().port)
  const installedBin = join(
    install,
    'node_modules/skill-layer/dist/server/cli.js',
  )
  await assert.rejects(
    run(process.execPath, [installedBin, '--port', busyPort, '--no-open'], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
    }),
    /Port \d+ is already in use\. Choose another with --port/,
  )
  await assert.rejects(
    run(process.execPath, [installedBin, '--no-open'], {
      env: { ...process.env, HOME: home, USERPROFILE: home, PORT: busyPort },
    }),
    /from the PORT environment variable is already in use/,
  )
  await new Promise((resolve) => busy.close(resolve))
  const url = await start()
  const page = await fetch(url)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /<html/)
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+)"/g)].map(
    (match) => match[1],
  )
  assert.ok(assets.length > 0, 'packaged client assets')
  for (const asset of assets)
    assert.equal((await fetch(`${url}${asset}`)).status, 200, asset)
  assert.equal((await fetch(`${url}/api/audit`)).status, 403)
  assert.equal(
    (await fetch(`${url}/api/audit`, { headers: { 'X-Skill-Layer': '1' } }))
      .status,
    405,
  )
  const rebound = await new Promise((resolve, reject) => {
    const req = request(
      url,
      { headers: { Host: 'attacker.example' } },
      (response) => {
        response.resume()
        resolve(response.statusCode)
      },
    )
    req.on('error', reject)
    req.end()
  })
  assert.equal(rebound, 403)
  for (const root of ['.agents/skills/tool', '.claude/skills/tool']) {
    await mkdir(join(home, root), { recursive: true })
    await writeFile(
      join(home, root, 'SKILL.md'),
      '---\nname: tool\ndescription: Test\n---\nSame\n',
    )
  }
  const terminal = await run(
    npm,
    [
      'exec',
      '--prefix',
      install,
      '--offline',
      '--',
      'skill-layer',
      'audit',
      '--user-only',
      '--json',
    ],
    { cwd: scratch, env: { ...process.env, HOME: home, USERPROFILE: home } },
  )
  assert.ok(
    JSON.parse(terminal.stdout).findings.some(
      (item) => item.kind === 'matching',
    ),
    'terminal audit reports the matching fixture',
  )
  const audit = await api(url, '/api/audit', 'POST', {})
  const finding = audit.findings.find((item) => item.kind === 'matching')
  assert.ok(finding, 'matching local audit fixture')
  const comparison = await api(url, '/api/audit/compare', 'POST', {
    reportId: audit.id,
    entryIds: finding.entryIds,
  })
  assert.ok(Array.isArray(comparison.differences))
  assert.equal(
    (await fetch(`${url}/api/library`, { headers: { 'X-Skill-Layer': '1' } }))
      .status,
    404,
  )
  assert.equal(
    (
      await fetch(`${url}/api/audit`, {
        method: 'POST',
        headers: {
          'X-Skill-Layer': '1',
          Origin: 'https://example.com',
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
    ).status,
    403,
  )
  await stop()
  process.stdout.write(
    'Packaged npm bin, notices, client assets, loopback protection, terminal audit, browser audit and comparison passed.\n',
  )
} finally {
  await stop()
  await rm(scratch, { recursive: true, force: true })
}
