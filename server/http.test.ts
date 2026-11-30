import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, type TestContext, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { parseAuditReport, parseCompareResult } from '../shared/audit.js'
import { auditSkills } from './audit.js'
import { startServer } from './http.js'

const run = promisify(execFile)

const temporaryDirectories: string[] = []
after(async () => {
  await Promise.all(
    temporaryDirectories.map((dir) =>
      rm(dir, { recursive: true, force: true }),
    ),
  )
})

async function fixture(t: TestContext, audit?: typeof auditSkills) {
  const dir = await mkdtemp(join(tmpdir(), 'skill-layer-http-'))
  temporaryDirectories.push(dir)
  const staticDir = join(dir, 'client')
  await mkdir(staticDir)
  await writeFile(
    join(staticDir, 'index.html'),
    '<!doctype html><h1>Skill Layer</h1>',
  )
  await writeFile(join(staticDir, 'entry.js'), 'export const working = true')
  await writeFile(join(staticDir, '.hidden'), 'hidden')
  await writeFile(join(dir, 'private.txt'), 'outside-static-secret')
  const app = await startServer({
    staticDir,
    audit,
  })
  t.after(() => app.close())
  return { ...app, dir, staticDir }
}

async function api(
  url: string,
  path: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return fetch(`${url}${path}`, {
    method,
    headers: {
      'X-Skill-Layer': '1',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function raw(
  url: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
) {
  return new Promise<{
    status: number
    body: string
    headers: import('node:http').IncomingHttpHeaders
  }>((resolveResponse, reject) => {
    const req = request(
      new URL(url),
      { path, headers, method: body === undefined ? 'GET' : 'PUT' },
      (response) => {
        let result = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => {
          result += chunk
        })
        response.once('end', () =>
          resolveResponse({
            status: response.statusCode ?? 0,
            body: result,
            headers: response.headers,
          }),
        )
        response.once('error', reject)
      },
    )
    req.once('error', reject)
    req.end(body)
  })
}

test('static files have MIME types and SPA fallback excludes missing files', async (t) => {
  const app = await fixture(t)
  for (const path of ['/', '/collections/favorites', '/settings/']) {
    const response = await fetch(`${app.url}${path}`)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /text\/html/)
    assert.match(await response.text(), /Skill Layer/)
  }
  const script = await fetch(`${app.url}/entry.js`)
  assert.match(script.headers.get('content-type') ?? '', /text\/javascript/)
  assert.match(await script.text(), /working/)
  const head = await fetch(`${app.url}/entry.js`, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  for (const path of [
    '/missing.js',
    '/.hidden',
    '/missing.js/nested',
    '/assets/missing.css',
  ]) {
    assert.equal((await fetch(`${app.url}${path}`)).status, 404)
  }
})

test('traversal, encoded traversal, malformed paths, and symlinks cannot escape the build', async (t) => {
  const app = await fixture(t)
  for (const path of [
    '/../private.txt',
    '/%2e%2e/private.txt',
    '/..%2fprivate.txt',
    '/%2e%2e%5cprivate.txt',
    '/%00',
    '/%zz',
    '//elsewhere/private.txt',
  ]) {
    const response = await raw(app.url, path)
    assert.equal(response.status, 400, path)
    assert.doesNotMatch(response.body, /outside-static-secret/)
  }
  if (process.platform !== 'win32') {
    await symlink(
      join(app.dir, 'private.txt'),
      join(app.staticDir, 'linked.txt'),
    )
    assert.equal((await fetch(`${app.url}/linked.txt`)).status, 403)
  }
})

test('CLI help, version, terminal audit and argument errors', async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'skill-layer-cli-')))
  temporaryDirectories.push(dir)
  const home = join(dir, 'home')
  const project = join(dir, 'project')
  await mkdir(join(home, '.agents/skills/deploy'), { recursive: true })
  await writeFile(
    join(home, '.agents/skills/deploy/SKILL.md'),
    '---\nname: deploy\ndescription: Ship it\n---\nSteps\n',
  )
  await mkdir(join(project, '.claude/skills/deploy'), { recursive: true })
  await writeFile(
    join(project, '.claude/skills/deploy/SKILL.md'),
    '---\nname: deploy\ndescription: Ship it\n---\nOther steps\n',
  )
  const cli = fileURLToPath(new URL('./cli.js', import.meta.url))
  const env = { ...process.env, HOME: home, PORT: '0', NO_COLOR: '1' }
  const help = await run(process.execPath, [cli, '--help'], { env })
  assert.match(help.stdout, /skill-layer audit \[--project PATH/)
  assert.match(
    (await run(process.execPath, [cli, '-v'], { env })).stdout,
    /^\d+\.\d+\.\d+\n$/,
  )
  const text = await run(process.execPath, [cli, 'audit'], {
    env,
    cwd: project,
  })
  assert.match(text.stdout, /1 skill name to review/)
  assert.match(text.stdout, /~\/\.agents\/skills\/deploy\/SKILL\.md/)
  assert.match(text.stdout, /\.claude\/skills\/deploy\/SKILL\.md/)
  const json = await run(
    process.execPath,
    [cli, 'audit', '--user-only', '--json'],
    { env, cwd: project },
  )
  const report = parseAuditReport(JSON.parse(json.stdout))
  assert.equal(report.projectPath, null)
  assert.equal(report.entries.length, 1)
  await mkdir(join(home, 'work'))
  const tilde = await run(
    process.execPath,
    [cli, 'audit', '--project=~/work', '--json'],
    { env },
  )
  assert.equal(
    parseAuditReport(JSON.parse(tilde.stdout)).projectPath,
    join(home, 'work'),
  )
  for (const [args, message] of [
    [['--port', '65536', '--no-open'], /Port must be an integer/],
    [['--unexpected'], /Unknown option/],
    [['status'], /Unknown command 'status'/],
    [['audit', '--port', '1'], /--port applies to the browser audit/],
    [['--json'], /--json applies to skill-layer audit/],
    [['audit', '--project', project, '--user-only'], /either --project/],
    [['audit', '--project', home], /separate from your home folder/],
  ] as const)
    await assert.rejects(
      run(process.execPath, [cli, ...args], { env }),
      message,
    )
  const busy = await fixture(t)
  await assert.rejects(
    run(
      process.execPath,
      [cli, '--port', new URL(busy.url).port, '--no-open'],
      { env },
    ),
    /Port \d+ is already in use\. Choose another with --port/,
  )
  await assert.rejects(
    run(process.execPath, [cli, '--no-open'], {
      env: { ...env, PORT: new URL(busy.url).port },
    }),
    /from the PORT environment variable is already in use/,
  )
  if (process.platform !== 'win32') {
    const bin = join(dir, 'skill-layer')
    await symlink(cli, bin)
    assert.match(
      (await run(process.execPath, [bin, '--help'], { env })).stdout,
      /Usage:/,
    )
  }
})

test('SPA fallback revalidates an index replaced with an outside symlink', {
  skip: process.platform === 'win32',
}, async (t) => {
  const app = await fixture(t)
  await unlink(join(app.staticDir, 'index.html'))
  await symlink(join(app.dir, 'private.txt'), join(app.staticDir, 'index.html'))
  for (const path of ['/index.html', '/collections/example', '/']) {
    const response = await fetch(`${app.url}${path}`)
    assert.equal(response.status, 403)
    assert.doesNotMatch(await response.text(), /outside-static-secret/)
  }
})

test('audit server rejects rebinding, cross-origin fetches and missing API authorization', async (t) => {
  const app = await fixture(t)
  assert.equal(
    (await raw(app.url, '/', { Host: 'attacker.example' })).status,
    403,
  )
  assert.equal(
    (
      await raw(app.url, '/api/audit', {
        Host: 'attacker.example',
        'X-Skill-Layer': '1',
      })
    ).status,
    403,
  )
  const rejectedHeaders: Record<string, string>[] = [
    { Origin: 'https://attacker.example' },
    { Referer: 'https://attacker.example/' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
    { 'X-Skill-Layer': '' },
  ]
  for (const headers of rejectedHeaders)
    assert.equal(
      (await api(app.url, '/api/audit', 'POST', {}, headers)).status,
      403,
    )
  assert.equal(
    (
      await api(app.url, '/api/audit', 'GET', undefined, {
        Origin: app.url,
        Referer: `${app.url}/`,
        'Sec-Fetch-Site': 'same-origin',
      })
    ).status,
    405,
  )
})

test('audit rejects cross-origin and malformed requests before scanning', async (t) => {
  let calls = 0
  const app = await fixture(t, async () => {
    calls++
    throw new Error('Unexpected scan')
  })
  assert.equal(
    (
      await api(
        app.url,
        '/api/audit',
        'POST',
        {},
        { Origin: 'https://example.com' },
      )
    ).status,
    403,
  )
  assert.equal(
    (await fetch(`${app.url}/api/audit`, { method: 'POST', body: '{}' }))
      .status,
    403,
  )
  assert.equal((await api(app.url, '/api/audit')).status, 405)
  assert.equal(
    (await api(app.url, '/api/audit', 'POST', { roots: ['/'] })).status,
    400,
  )
  assert.equal(
    (await api(app.url, '/api/audit', 'POST', { projectPath: '../private' }))
      .status,
    400,
  )
  assert.equal(calls, 0)
})

test('audit returns filesystem findings without changing skill contents', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'skill-layer-audit-api-'))
  temporaryDirectories.push(home)
  const skillDir = join(home, '.agents/skills/example')
  await mkdir(skillDir, { recursive: true })
  const contents =
    '---\nname: example\ndescription: Test\n---\nPrivate instructions stay local\n'
  await writeFile(join(skillDir, 'SKILL.md'), contents)
  const app = await fixture(t, (input, options) =>
    auditSkills(input, { ...options, home, systemRoots: [] }),
  )
  const response = await api(app.url, '/api/audit', 'POST', {})
  assert.equal(response.status, 200)
  const report = parseAuditReport(await response.json())
  assert.equal(report.entries[0].name, 'example')
  assert.equal(report.roots.length, 4)
  assert.ok(!JSON.stringify(report).includes('Private instructions'))
  assert.equal(await readFile(join(skillDir, 'SKILL.md'), 'utf8'), contents)
})

test('audit permits one scan and cancels it when the server closes', async (t) => {
  const events = new EventEmitter()
  const started = once(events, 'started')
  const cancelled = once(events, 'cancelled')
  const app = await fixture(t, async (_input, options) => {
    events.emit('started')
    await new Promise<void>((resolve) =>
      options?.signal?.addEventListener(
        'abort',
        () => {
          events.emit('cancelled')
          resolve()
        },
        { once: true },
      ),
    )
    throw new DOMException('Aborted', 'AbortError')
  })
  const first = api(app.url, '/api/audit', 'POST', {})
  await started
  assert.equal((await api(app.url, '/api/audit', 'POST', {})).status, 409)
  const closing = app.close()
  await cancelled
  assert.equal((await first).status, 504)
  await closing
})

test('compare accepts only copies from a stored audit finding, never client paths', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'skill-layer-compare-api-'))
  temporaryDirectories.push(home)
  for (const [root, script] of [
    ['.agents/skills/tool', 'one'],
    ['.claude/skills/tool', 'two'],
    ['.cursor/skills/other', 'three'],
  ]) {
    await mkdir(join(home, root, 'scripts'), { recursive: true })
    await writeFile(
      join(home, root, 'SKILL.md'),
      `---\nname: ${root.split('/').at(-1)}\ndescription: Test\n---\nPrivate instructions\n`,
    )
    await writeFile(join(home, root, 'scripts/run.sh'), script)
  }
  const app = await fixture(t, (input, options) =>
    auditSkills(input, { ...options, home, systemRoots: [] }),
  )
  const report = parseAuditReport(
    await (await api(app.url, '/api/audit', 'POST', {})).json(),
  )
  const finding = report.findings.find((item) => item.kind === 'matching')
  assert.ok(finding)
  const other = report.entries.find((entry) => entry.name === 'other')
  assert.ok(other)
  const cases: [unknown, number, Record<string, string>?][] = [
    [
      { reportId: report.id, entryIds: finding.entryIds },
      403,
      { Origin: 'https://example.com' },
    ],
    [{ reportId: report.id, entryIds: finding.entryIds, paths: ['/'] }, 400],
    [{ reportId: report.id, entryIds: [finding.entryIds[0]] }, 400],
    [
      {
        reportId: report.id,
        entryIds: [finding.entryIds[0], finding.entryIds[0]],
      },
      400,
    ],
    [{ reportId: report.id, entryIds: [finding.entryIds[0], other.id] }, 400],
    [{ reportId: 'unknown', entryIds: finding.entryIds }, 409],
    [{ reportId: report.id, entryIds: ['/etc/passwd', '../x'] }, 400],
  ]
  for (const [body, status, headers] of cases)
    assert.equal(
      (await api(app.url, '/api/audit/compare', 'POST', body, headers)).status,
      status,
      JSON.stringify(body),
    )
  assert.equal((await api(app.url, '/api/audit/compare')).status, 405)
  const response = await api(app.url, '/api/audit/compare', 'POST', {
    reportId: report.id,
    entryIds: finding.entryIds,
  })
  assert.equal(response.status, 200)
  const result = parseCompareResult(await response.json())
  assert.deepEqual(
    result.differences.map((file) => file.path),
    ['scripts/run.sh'],
  )
  assert.ok(!JSON.stringify(result).includes('Private instructions'))
})

test('a new audit replaces a running comparison instead of failing', async (t) => {
  const events = new EventEmitter()
  const started = once(events, 'started')
  const home = await mkdtemp(join(tmpdir(), 'skill-layer-supersede-'))
  temporaryDirectories.push(home)
  for (const root of ['.agents/skills/tool', '.claude/skills/tool']) {
    await mkdir(join(home, root), { recursive: true })
    await writeFile(
      join(home, root, 'SKILL.md'),
      '---\nname: tool\ndescription: Test\n---\nSame\n',
    )
  }
  const dir = await mkdtemp(join(tmpdir(), 'skill-layer-http-'))
  temporaryDirectories.push(dir)
  await mkdir(join(dir, 'client'))
  await writeFile(join(dir, 'client/index.html'), '<!doctype html>')
  const app = await startServer({
    staticDir: join(dir, 'client'),
    audit: (input, options) =>
      auditSkills(input, { ...options, home, systemRoots: [] }),
    compare: async (_name, _reportId, _entries, options) => {
      events.emit('started')
      await new Promise((resolve) =>
        options?.signal?.addEventListener('abort', resolve, { once: true }),
      )
      throw new DOMException('Aborted', 'AbortError')
    },
  })
  t.after(() => app.close())
  const report = parseAuditReport(
    await (await api(app.url, '/api/audit', 'POST', {})).json(),
  )
  const finding = report.findings.find((item) => item.kind === 'matching')
  assert.ok(finding)
  const comparing = api(app.url, '/api/audit/compare', 'POST', {
    reportId: report.id,
    entryIds: finding.entryIds,
  })
  await started
  assert.equal(
    (
      await api(app.url, '/api/audit/compare', 'POST', {
        reportId: report.id,
        entryIds: finding.entryIds,
      })
    ).status,
    409,
  )
  assert.equal((await api(app.url, '/api/audit', 'POST', {})).status, 200)
  assert.equal((await comparing).status, 504)
})

test('audit defaults expose only the launch folder chosen by the CLI', async (t) => {
  const app = await fixture(t)
  const empty = await api(app.url, '/api/audit/defaults')
  assert.deepEqual(await empty.json(), { projectPath: null })
  assert.equal(
    (await api(app.url, '/api/audit/defaults', 'POST', {})).status,
    405,
  )
  assert.equal(
    (await fetch(`${app.url}/api/audit/defaults`)).status,
    403,
    'requires the API header',
  )
  const staticDir = app.staticDir
  const launched = await startServer({ staticDir, defaultProject: '/work/app' })
  t.after(() => launched.close())
  const response = await api(launched.url, '/api/audit/defaults')
  assert.deepEqual(await response.json(), { projectPath: '/work/app' })
})
