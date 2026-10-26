import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import {
  mkdir,
  mkdtemp,
  readFile,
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
import { parseAuditReport } from '../shared/audit.js'
import type { LibraryDocument } from '../shared/library.js'
import { MAX_LIBRARY_BYTES, parseLibrary } from '../shared/library-schema.js'
import { auditSkills } from './audit.js'
import { type Resolver, startServer } from './http.js'
import { type LibraryStore, openLibraryStore } from './store.js'

const run = promisify(execFile)

const blank: LibraryDocument = {
  version: 1,
  revision: 0,
  skills: [],
  collections: [],
}
const resolved = {
  skills: [
    {
      name: 'design',
      title: 'Design',
      description: 'Design guidance.',
      source: 'owner/repo',
    },
  ],
}

const temporaryDirectories: string[] = []
after(async () => {
  await Promise.all(
    temporaryDirectories.map((dir) =>
      rm(dir, { recursive: true, force: true }),
    ),
  )
})

async function fixture(
  t: TestContext,
  resolver: Resolver = async () => resolved,
  transformStore: (store: LibraryStore) => LibraryStore = (store) => store,
  audit?: typeof auditSkills,
) {
  const dir = await mkdtemp(join(tmpdir(), 'skill-layer-http-'))
  temporaryDirectories.push(dir)
  const staticDir = join(dir, 'client')
  const dataDir = join(dir, 'data')
  await mkdir(staticDir)
  await writeFile(
    join(staticDir, 'index.html'),
    '<!doctype html><h1>Skill Layer</h1>',
  )
  await writeFile(join(staticDir, 'entry.js'), 'export const working = true')
  await writeFile(join(staticDir, '.hidden'), 'hidden')
  await writeFile(join(dir, 'private.txt'), 'outside-static-secret')
  const store = transformStore(await openLibraryStore(dataDir))
  const app = await startServer({
    store,
    resolveSkills: resolver,
    staticDir,
    audit,
  })
  t.after(() => app.close())
  return { ...app, dir, staticDir, dataDir, store }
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

test('collection import saves once, reuses references, and returns an existing snapshot unchanged', async (t) => {
  let resolves = 0
  const app = await fixture(t, async () => {
    resolves++
    throw new Error('Import must not resolve sources')
  })
  const original = await app.store.update({
    ...blank,
    collections: [{ id: 'old', name: 'Original' }],
    skills: [
      {
        ...resolved.skills[0],
        id: 'keep',
        title: 'My title',
        collections: ['old'],
      },
    ],
  })
  const collection = {
    skillLayerCollection: 1,
    name: 'Shared',
    skills: [
      resolved.skills[0],
      {
        ...resolved.skills[0],
        name: 'new-skill',
        source: 'other/repo/path#release%2Fv1',
      },
    ],
  }
  const response = await api(app.url, '/api/collections/import', 'POST', {
    revision: original.revision,
    collection,
  })
  assert.equal(response.status, 200)
  const result = await response.json()
  const saved = parseLibrary(result.library)
  assert.equal(saved.revision, original.revision + 1)
  assert.equal(saved.skills.length, 2)
  assert.equal(saved.skills[0].id, 'keep')
  assert.equal(saved.skills[0].title, 'My title')
  assert.deepEqual(saved.skills[0].collections, ['old', result.collectionId])
  assert.equal(saved.skills[1].source, collection.skills[1].source)
  assert.deepEqual(await app.store.read(), saved)
  const repeat = await api(app.url, '/api/collections/import', 'POST', {
    revision: saved.revision,
    collection,
  })
  assert.equal(repeat.status, 200)
  assert.deepEqual(await repeat.json(), result)
  assert.equal(resolves, 0)
})

test('collection import rejects unsafe payloads, name conflicts, stale revisions and unauthorized requests without writing', async (t) => {
  const app = await fixture(t)
  const original = await app.store.update({
    ...blank,
    collections: [{ id: 'same', name: 'Shared' }],
  })
  const collection = {
    skillLayerCollection: 1,
    name: 'Shared',
    skills: resolved.skills,
  }
  for (const invalid of [
    { revision: original.revision, collection },
    {
      revision: original.revision,
      collection: {
        ...collection,
        name: 'New',
        skills: [
          ...resolved.skills,
          { ...resolved.skills[0], source: 'owner/repo/github.com/other/repo' },
        ],
      },
    },
    {
      revision: original.revision,
      collection: {
        ...collection,
        name: 'New',
        skills: [{ ...resolved.skills[0], source: '/tmp/local' }],
      },
    },
    {
      revision: original.revision,
      collection: { ...collection, skillLayerCollection: 99 },
    },
  ])
    assert.equal(
      (await api(app.url, '/api/collections/import', 'POST', invalid)).status,
      400,
    )
  assert.equal(
    (
      await api(app.url, '/api/collections/import', 'POST', {
        revision: 0,
        collection,
      })
    ).status,
    409,
  )
  assert.equal(
    (
      await api(
        app.url,
        '/api/collections/import',
        'POST',
        { revision: original.revision, collection },
        { Origin: 'https://example.com' },
      )
    ).status,
    403,
  )
  assert.equal(
    (
      await fetch(`${app.url}/api/collections/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: original.revision, collection }),
      })
    ).status,
    403,
  )
  assert.equal(
    (await api(app.url, '/api/collections/import', 'GET')).status,
    405,
  )
  assert.deepEqual(await app.store.read(), original)
})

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

test('real HTTP saves a library, reports conflicts, and persists through restart', async (t) => {
  const app = await fixture(t)
  const initial = await api(app.url, '/api/library')
  assert.equal(initial.status, 200)
  assert.equal(initial.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await initial.json(), blank)
  const edit: LibraryDocument = {
    ...blank,
    collections: [{ id: 'saved', name: 'Saved' }],
    skills: [{ ...resolved.skills[0], id: 'design', collections: ['saved'] }],
  }
  const savedResponse = await api(app.url, '/api/library', 'PUT', edit)
  assert.equal(savedResponse.status, 200)
  const saved = parseLibrary(await savedResponse.json())
  assert.equal(saved.revision, 1)
  const conflict = await api(app.url, '/api/library', 'PUT', edit)
  assert.equal(conflict.status, 409)
  assert.match(await conflict.text(), /another tab/)
  await app.close()
  const reopened = await startServer({
    store: await openLibraryStore(app.dataDir),
    resolveSkills: async () => resolved,
    staticDir: app.staticDir,
  })
  t.after(() => reopened.close())
  assert.deepEqual(
    await (await api(reopened.url, '/api/library')).json(),
    saved,
  )
})

test('origin, host, referrer, and custom header protect GET and mutations', async (t) => {
  const app = await fixture(t)
  for (const method of ['GET', 'PUT']) {
    const body = method === 'PUT' ? blank : undefined
    const rejectedHeaders: Record<string, string>[] = [
      { Origin: 'https://evil.example' },
      { Origin: 'null' },
      { Origin: 'http://localhost:1234' },
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'same-site' },
      { Referer: 'https://evil.example/page' },
      { 'X-Skill-Layer': '' },
    ]
    for (const headers of rejectedHeaders) {
      const response = await api(app.url, '/api/library', method, body, headers)
      assert.equal(response.status, 403)
      assert.equal(response.headers.get('access-control-allow-origin'), null)
    }
  }
  const rebinding = await raw(app.url, '/api/library', {
    Host: 'attacker.example',
    'X-Skill-Layer': '1',
  })
  assert.equal(rebinding.status, 403)
  assert.equal(
    (await raw(app.url, '/', { Host: 'attacker.example' })).status,
    403,
  )
  const sameOrigin = await api(app.url, '/api/library', 'GET', undefined, {
    Origin: app.url,
    Referer: `${app.url}/collections`,
    'Sec-Fetch-Site': 'same-origin',
  })
  assert.equal(sameOrigin.status, 200)
  const preflight = await api(app.url, '/api/library', 'OPTIONS', undefined, {
    Origin: 'https://evil.example',
  })
  assert.equal(preflight.status, 403)
  assert.deepEqual(await (await api(app.url, '/api/library')).json(), blank)
})

test('mutations require bounded UTF-8 JSON and validated fields', async (t) => {
  const app = await fixture(t)
  const baseHeaders = {
    'X-Skill-Layer': '1',
    'Content-Type': 'application/json',
  }
  assert.equal(
    (
      await raw(
        app.url,
        '/api/library',
        { 'X-Skill-Layer': '1', 'Content-Type': 'text/plain' },
        JSON.stringify(blank),
      )
    ).status,
    415,
  )
  assert.equal(
    (await raw(app.url, '/api/library', baseHeaders, '{')).status,
    400,
  )
  assert.equal(
    (await api(app.url, '/api/library', 'PUT', { ...blank, revision: -1 }))
      .status,
    400,
  )
  assert.equal(
    (await api(app.url, '/api/library', 'PUT', { ...blank, extra: 'bad' }))
      .status,
    400,
  )
  assert.equal(
    (
      await raw(
        app.url,
        '/api/library',
        baseHeaders,
        ' '.repeat(MAX_LIBRARY_BYTES + 1),
      )
    ).status,
    413,
  )
  assert.equal(
    (
      await raw(
        app.url,
        '/api/library',
        { ...baseHeaders, 'Content-Encoding': 'gzip' },
        '{}',
      )
    ).status,
    415,
  )
  assert.equal(
    (await api(app.url, '/api/resolve', 'POST', { reference: '' })).status,
    400,
  )
  assert.equal(
    (
      await api(app.url, '/api/resolve', 'POST', {
        reference: 'owner/repo',
        path: '/etc/passwd',
      })
    ).status,
    400,
  )
  assert.equal(
    (
      await api(app.url, '/api/resolve', 'POST', {
        reference: 'x'.repeat(20_000),
      })
    ).status,
    413,
  )
})

test('resolve delegates only validated input and does not modify the library', async (t) => {
  const calls: string[] = []
  const app = await fixture(t, async (reference, options) => {
    calls.push(reference)
    assert.ok(options?.signal instanceof AbortSignal)
    return resolved
  })
  const response = await api(app.url, '/api/resolve', 'POST', {
    reference: ' owner/repo ',
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), resolved)
  assert.deepEqual(calls, ['owner/repo'])
  assert.deepEqual(await app.store.read(), blank)
})

test('resolve explains invalid references without processing them', async (t) => {
  const calls: string[] = []
  const app = await fixture(t, async (reference) => {
    calls.push(reference)
    return resolved
  })
  const cases = [
    {
      body: { reference: ' \n\t ' },
      error: 'Paste a skill link or install command.',
    },
    {
      body: { reference: 'a'.repeat(4097) },
      error:
        'This reference is too long (maximum 4,096 characters). Paste a shorter link or install command.',
    },
    {
      body: { reference: 'owner/repo\u0000' },
      error:
        'The pasted text contains unsupported characters. Copy the link or command again.',
    },
    {
      body: { reference: 42 },
      error:
        'We couldn’t read this preview request. Reload the app and try again.',
    },
    {
      body: { reference: 'owner/repo', extra: true },
      error:
        'We couldn’t read this preview request. Reload the app and try again.',
    },
  ]
  for (const { body, error } of cases) {
    const response = await api(app.url, '/api/resolve', 'POST', body)
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error })
  }
  assert.deepEqual(calls, [])
  assert.deepEqual(await app.store.read(), blank)
  const longestAllowed = 'a'.repeat(4096)
  const response = await api(app.url, '/api/resolve', 'POST', {
    reference: longestAllowed,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(calls, [longestAllowed])
})

test('resolver failures and unknown API routes return JSON errors', async (t) => {
  const app = await fixture(t, async () => {
    throw new Error('Repository is unavailable.')
  })
  for (const [path, method, status] of [
    ['/api/unknown', 'GET', 404],
    ['/api', 'GET', 404],
    ['/api/library', 'POST', 405],
    ['/api/resolve', 'GET', 405],
  ] satisfies [string, string, number][]) {
    const response = await api(app.url, path, method)
    assert.equal(response.status, status)
    assert.match(
      response.headers.get('content-type') ?? '',
      /application\/json/,
    )
    const body: unknown = await response.json()
    assert.ok(
      typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof body.error === 'string',
    )
  }
  const response = await api(app.url, '/api/resolve', 'POST', {
    reference: 'owner/repo',
  })
  assert.equal(response.status, 422)
  assert.deepEqual(await response.json(), {
    error: 'Repository is unavailable.',
  })
})

test('corrupt live libraries return an error without overwriting the file', async (t) => {
  const app = await fixture(t)
  await writeFile(app.store.path, '{broken')
  assert.equal((await api(app.url, '/api/library')).status, 500)
  assert.equal((await api(app.url, '/api/library', 'PUT', blank)).status, 500)
  assert.equal(await readFile(app.store.path, 'utf8'), '{broken')
})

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

test('CLI help and invalid arguments do not create a library, including through a bin symlink', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-layer-cli-'))
  temporaryDirectories.push(dir)
  const dataDir = join(dir, 'unused-data')
  const cli = fileURLToPath(new URL('./cli.js', import.meta.url))
  const env = { ...process.env, SKILL_LAYER_DATA_DIR: dataDir, PORT: '0' }
  const help = await run(process.execPath, [cli, '--help'], { env })
  assert.match(help.stdout, /Usage: skill-layer/)
  await assert.rejects(
    run(process.execPath, [cli, '--port', '65536', '--no-open'], { env }),
    /Port must be an integer/,
  )
  await assert.rejects(
    run(process.execPath, [cli, '--unexpected'], { env }),
    /Unknown option/,
  )
  if (process.platform !== 'win32') {
    const bin = join(dir, 'skill-layer')
    await symlink(cli, bin)
    assert.match(
      (await run(process.execPath, [bin, '--help'], { env })).stdout,
      /Usage: skill-layer/,
    )
  }
  await assert.rejects(readFile(join(dataDir, 'library.json')), {
    code: 'ENOENT',
  })
  await assert.rejects(readFile(join(dataDir, 'library.lock')), {
    code: 'ENOENT',
  })
})

test('CLI releases its lock and preserves the library after a terminal hangup', {
  skip: process.platform === 'win32',
  timeout: 10_000,
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-layer-hangup-'))
  temporaryDirectories.push(dir)
  const store = await openLibraryStore(dir)
  const saved = await store.update(blank)
  await store.close()
  const child = spawn(
    process.execPath,
    [
      fileURLToPath(new URL('./cli.js', import.meta.url)),
      '--port',
      '0',
      '--data-dir',
      dir,
      '--no-open',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const exited = once(child, 'exit')
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await exited
    }
  })
  await once(child.stdout, 'data')
  child.kill('SIGHUP')
  assert.deepEqual(await exited, [0, null])
  await assert.rejects(readFile(join(dir, 'library.lock')), { code: 'ENOENT' })
  const reopened = await openLibraryStore(dir)
  t.after(() => reopened.close())
  assert.deepEqual(await reopened.read(), saved)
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

test('shutdown lets an active save receive its acknowledgment before releasing the lock', async (t) => {
  const events = new EventEmitter()
  const app = await fixture(t, undefined, (store) => ({
    ...store,
    update: async (value) => {
      const finished = once(events, 'finish')
      events.emit('saving')
      await finished
      return store.update(value)
    },
  }))
  const started = once(events, 'saving')
  const request = api(app.url, '/api/library', 'PUT', blank)
  await started
  const closing = app.close()
  events.emit('finish')
  const response = await request
  assert.equal(response.status, 200)
  assert.equal(parseLibrary(await response.json()).revision, 1)
  await closing
  assert.equal(JSON.parse(await readFile(app.store.path, 'utf8')).revision, 1)
})

test('resolver input preserves multiline copied commands for command validation', async (t) => {
  const command = 'npx skills add owner/repo \\\n  --skill design\t--yes'
  const app = await fixture(t, async (reference) => {
    assert.equal(reference, command)
    return resolved
  })
  const response = await api(app.url, '/api/resolve', 'POST', {
    reference: command,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), resolved)
})

test('audit rejects cross-origin and malformed requests before scanning', async (t) => {
  let calls = 0
  const app = await fixture(t, undefined, undefined, async () => {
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

test('audit returns filesystem findings without changing library or skill contents', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'skill-layer-audit-api-'))
  temporaryDirectories.push(home)
  const skillDir = join(home, '.agents/skills/example')
  await mkdir(skillDir, { recursive: true })
  const contents =
    '---\nname: example\ndescription: Test\n---\nPrivate instructions stay local\n'
  await writeFile(join(skillDir, 'SKILL.md'), contents)
  const app = await fixture(t, undefined, undefined, (input, options) =>
    auditSkills(input, { ...options, home }),
  )
  const before = await app.store.read()
  const response = await api(app.url, '/api/audit', 'POST', {})
  assert.equal(response.status, 200)
  const report = parseAuditReport(await response.json())
  assert.equal(report.entries[0].name, 'example')
  assert.equal(report.roots.length, 4)
  assert.ok(!JSON.stringify(report).includes('Private instructions'))
  assert.deepEqual(await app.store.read(), before)
  assert.equal(await readFile(join(skillDir, 'SKILL.md'), 'utf8'), contents)
})

test('audit permits one scan and cancels it when the server closes', async (t) => {
  const events = new EventEmitter()
  const started = once(events, 'started')
  const cancelled = once(events, 'cancelled')
  const app = await fixture(
    t,
    undefined,
    undefined,
    async (_input, options) => {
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
    },
  )
  const first = api(app.url, '/api/audit', 'POST', {})
  await started
  assert.equal((await api(app.url, '/api/audit', 'POST', {})).status, 409)
  const closing = app.close()
  await cancelled
  assert.equal((await first).status, 504)
  await closing
})
