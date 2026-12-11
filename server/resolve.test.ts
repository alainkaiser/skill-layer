import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { skillCommands } from '../app/lib/commands.js'
import { canonicalSource, parseSourceInput } from '../shared/source-input.js'
import { createSkillsResolver, ResolveError } from './resolve.js'
import { limits } from './resolver-github.js'

const commitSha = 'a'.repeat(40)
const treeSha = 'b'.repeat(40)
const apiBase = 'https://api.github.com/repos/acme/skills'
const rawBase = `https://raw.githubusercontent.com/acme/skills/${commitSha}`
const webSkill =
  '---\nname: Web Design\ndescription: >-\n  Review the interface\n  and its accessibility.\nmetadata:\n  version: 1\n---\n# Instructions\n'
const codeSkill =
  '---\nname: Code_Review\ndescription: "Check code: carefully"\n---\n'

function treeEntry(path: string, content = webSkill) {
  return {
    path,
    mode: '100644',
    type: 'blob',
    sha: 'c'.repeat(40),
    size: Buffer.byteLength(content),
  }
}

function fixture(
  files: Record<string, string> = {
    'skills/web/SKILL.md': webSkill,
    'skills/code/SKILL.md': codeSkill,
  },
) {
  const responses = new Map<string, () => Response>([
    [apiBase, () => Response.json({ private: false, default_branch: 'main' })],
    [`${apiBase}/commits/main`, () => new Response(commitSha)],
    [
      `${apiBase}/git/trees/${commitSha}?recursive=1`,
      () =>
        Response.json({
          sha: treeSha,
          truncated: false,
          tree: Object.entries(files).map(([path, content]) =>
            treeEntry(path, content),
          ),
        }),
    ],
    ...Object.entries(files).map(
      ([path, content]): [string, () => Response] => [
        `${rawBase}/${path}`,
        () => new Response(content),
      ],
    ),
  ])
  const requests: Array<{ url: string; init?: RequestInit }> = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    requests.push({ url, init })
    const response = responses.get(url)
    assert.ok(response, `Unexpected fixture URL: ${url}`)
    return response()
  }
  return {
    responses,
    requests,
    fetcher,
    resolve: createSkillsResolver(fetcher),
  }
}

test('parses the supported source forms and preserves ref and selector intent', () => {
  const plain = parseSourceInput('Acme/Skills')
  assert.deepEqual(plain, {
    owner: 'acme',
    repo: 'skills',
    ref: null,
    path: '',
    target: 'directory',
    selectors: [],
    fullDepth: false,
    refFromTreeUrl: false,
  })
  assert.deepEqual(
    parseSourceInput('https://github.com/Acme/Skills.git/'),
    plain,
  )
  const pinned = parseSourceInput(
    'npx skills add acme/skills@v1.2.3 --skill "Web Design"',
  )
  assert.equal(pinned.ref, 'v1.2.3')
  assert.deepEqual(pinned.selectors, [{ kind: 'name', value: 'Web Design' }])
  assert.equal(
    canonicalSource(pinned, 'skills/web/SKILL.md'),
    'acme/skills/skills/web#v1.2.3',
  )
  const commit = parseSourceInput(`acme/skills@${'f'.repeat(40)}`)
  assert.deepEqual([commit.ref, commit.selectors], ['f'.repeat(40), []])
  assert.deepEqual(
    [
      parseSourceInput('acme/skills@web-design').ref,
      parseSourceInput('acme/skills@web-design').selectors,
    ],
    [null, [{ kind: 'name', value: 'web-design' }]],
  )
  assert.deepEqual(parseSourceInput('github:Acme/Skills'), plain)
  assert.deepEqual(
    parseSourceInput('https://skills.sh/acme/skills/web-design').selectors,
    [{ kind: 'slug', value: 'web-design' }],
  )
  assert.deepEqual(
    parseSourceInput('acme/skills@Web Design#v1.2.3').selectors,
    [{ kind: 'name', value: 'Web Design' }],
  )
  const branch = parseSourceInput('acme/skills/skills/web#feature%2Fnew')
  assert.equal(branch.ref, 'feature/new')
  assert.equal(branch.path, 'skills/web')
  assert.equal(
    canonicalSource(branch, 'skills/web/SKILL.md'),
    'acme/skills/skills/web#feature%2Fnew',
  )
  const tree = parseSourceInput(
    'https://github.com/acme/skills/tree/main/skills/web',
  )
  assert.equal(tree.ref, 'main')
  assert.equal(tree.path, 'skills/web')
  const blob = parseSourceInput(
    'https://github.com/acme/skills/blob/main/skills/web/SKILL.md',
  )
  assert.equal(blob.target, 'file')
  assert.equal(blob.path, 'skills/web/SKILL.md')
})

test('parses copied commands as data with quoted names and installation flags', () => {
  const parsed = parseSourceInput(
    'npx --yes skills@1.7.4 add acme/skills --skill "Web Design" Code_Review -s "Web Design" --agent codex claude-code -g -y --copy --list',
  )
  assert.deepEqual(parsed.selectors, [
    { kind: 'name', value: 'Web Design' },
    { kind: 'name', value: 'Code_Review' },
  ])
  assert.deepEqual(
    parseSourceInput("npx skills add acme/skills -s '*' -a '*' --all")
      .selectors,
    [],
  )
  assert.deepEqual(
    parseSourceInput('npx skills add acme/skills \\\n --skill="Web Design"')
      .selectors,
    [{ kind: 'name', value: 'Web Design' }],
  )
  assert.equal(
    parseSourceInput('npx skills add acme/skills --full-depth').fullDepth,
    true,
  )
})

test('rejects shell injection and malformed commands before any network request', async () => {
  const inputs = [
    'npx skills add acme/skills; touch /tmp/should-not-exist',
    'npx skills add acme/skills && echo unsafe',
    'npx skills add acme/skills | sh',
    'npx skills add $(echo acme/skills)',
    'npx skills add `echo acme/skills`',
    'npx skills add acme/skills > file',
    'npx skills add acme/skills --skill "$(echo unsafe)"',
    'npx skills add acme/skills --skill "$HOME"',
    'npx skills add acme/skills --skill "`echo unsafe`"',
    'npx skills add acme/skills\necho unsafe',
    'npx skills add acme/skills --skill "unterminated',
    'npx skills add acme/skills --skill ""',
    'npx skills add acme/skills --skill',
    'npx skills add acme/skills --unsupported value',
    'npx skills add acme/skills other/repo',
    'npx skills use acme/skills',
    'npx --package=evil skills add acme/skills',
    'npx skills add acme/skills --skill Web --all',
    "npx skills add acme/skills --skill '*' Web",
    'npx skills add acme/skills@Web --skill Other',
  ]
  const remote = fixture()
  for (const input of inputs)
    await assert.rejects(remote.resolve(input), {
      name: 'ResolveError',
      status: 400,
    })
  assert.equal(remote.requests.length, 0)
})

test('generated commands preserve quoted literal skill names when captured again', async () => {
  for (const name of [
    'Design & UX',
    "design's $(printf BAD); `printf BAD`",
    'Review | improve <code>',
  ]) {
    const remote = fixture({
      'skills/design/SKILL.md': `---\nname: ${JSON.stringify(name)}\ndescription: Review code.\n---\n`,
    })
    const original = await remote.resolve('acme/skills')
    const command = skillCommands(
      original.skills.map((skill) => ({
        ...skill,
        id: 'design',
        collections: [],
      })),
    )[0]
    assert.ok(command)
    assert.deepEqual(await remote.resolve(command), original)
  }
  assert.deepEqual(
    parseSourceInput('npx skills add acme/skills --skill "Design & UX"')
      .selectors,
    [{ kind: 'name', value: 'Design & UX' }],
  )
})

test('ambiguous repository paths cannot produce commands targeting another source', async () => {
  for (const path of [
    'skills/github.com/other/repo/SKILL.md',
    'skills/notgithub.com/other/repo/SKILL.md',
    'skills/gitlab.com/other/repo/SKILL.md',
  ]) {
    const remote = fixture({ [path]: webSkill })
    await assert.rejects(remote.resolve('acme/skills'), {
      name: 'ResolveError',
      status: 422,
      message: /ambiguous to the skills CLI/,
    })
  }
  assert.throws(
    () =>
      canonicalSource(
        parseSourceInput('acme/skills'),
        'skills/domain:port/SKILL.md',
      ),
    { name: 'ResolveError', status: 422 },
  )
})

test('rejects unsupported hosts credentials local sources and URL traversal', () => {
  const inputs = [
    './skills',
    '/tmp/skills',
    '../skills',
    'C:\\skills',
    'file:///tmp/skills',
    'git@github.com:acme/skills.git',
    'https://gitlab.com/acme/skills',
    'https://localhost/acme/skills',
    'https://127.0.0.1/acme/skills',
    'https://github.com.evil.test/acme/skills',
    'https://github.com@evil.test/acme/skills',
    'https://user:pass@github.com/acme/skills',
    'https://github.com:8443/acme/skills',
    'https://github.com/acme/skills?url=https://evil.test',
    'https://github.com/acme/skills/tree/main/../secret',
    'https://github.com/acme/skills/tree/main/%2E%2E/secret',
    'https://github.com/acme/skills/tree/main/%2F..%2Fsecret',
    'https://github.com/acme/skills/blob/main/README.md',
    'https://github.com/acme/skills/issues/1',
    'https://skills.sh/p/pack',
    'acme/skills/../../secret',
    'acme/skills#',
    'acme/skills#%ZZ',
    'acme/skills\u0000',
    'a'.repeat(8193),
    '',
  ]
  for (const input of inputs)
    assert.throws(() => parseSourceInput(input), ResolveError)
})

test('discovers real YAML metadata deterministically and only reads allowlisted hosts', async () => {
  const remote = fixture()
  const result = await remote.resolve('Acme/Skills')
  assert.deepEqual(result, {
    skills: [
      {
        name: 'Code_Review',
        title: 'Code_Review',
        description: 'Check code: carefully',
        source: 'acme/skills/skills/code',
      },
      {
        name: 'Web Design',
        title: 'Web Design',
        description: 'Review the interface and its accessibility.',
        source: 'acme/skills/skills/web',
      },
    ],
  })
  assert.equal(remote.requests.length, 5)
  assert.equal(
    new Headers(
      remote.requests.find(({ url }) => url === `${apiBase}/commits/main`)?.init
        ?.headers,
    ).get('accept'),
    'application/vnd.github.sha',
  )
  for (const { url, init } of remote.requests) {
    assert.ok(
      ['api.github.com', 'raw.githubusercontent.com'].includes(
        new URL(url).hostname,
      ),
    )
    assert.equal(init?.method, 'GET')
    assert.equal(init?.redirect, 'manual')
    assert.equal(init?.credentials, 'omit')
    assert.equal(new Headers(init?.headers).has('authorization'), false)
  }
  assert.ok(
    remote.requests.some(({ url }) => url === `${rawBase}/skills/web/SKILL.md`),
  )
})

test('matches exact command names case insensitively and skills directory slugs', async () => {
  const remote = fixture()
  const command = await remote.resolve(
    'npx skills add acme/skills --skill "web design" "WEB DESIGN"',
  )
  const link = await remote.resolve('https://skills.sh/acme/skills/web-design')
  assert.deepEqual(link, command)
  assert.equal(link.skills.length, 1)
  assert.equal(link.skills[0]?.name, 'Web Design')
  await assert.rejects(
    remote.resolve('npx skills add acme/skills --skill web-design'),
    { status: 400 },
  )
  await assert.rejects(
    remote.resolve('npx skills add acme/skills --skill "Web Design" missing'),
    { status: 400 },
  )
})

test('preserves explicit refs and scopes tree and blob links to their exact path', async () => {
  const remote = fixture()
  const commit = remote.responses.get(`${apiBase}/commits/main`)
  assert.ok(commit)
  remote.responses.set(`${apiBase}/commits/feature%2Fnew`, commit)
  const tree = await remote.resolve(
    'https://github.com/acme/skills/tree/feature%2Fnew/skills/web',
  )
  assert.deepEqual(
    tree.skills.map(({ source, name }) => ({ source, name })),
    [{ source: 'acme/skills/skills/web#feature%2Fnew', name: 'Web Design' }],
  )
  const blob = await remote.resolve(
    'https://github.com/acme/skills/blob/feature%2Fnew/skills/web/SKILL.md',
  )
  assert.deepEqual(blob, tree)
  assert.equal(
    remote.requests.filter(({ url }) => url.endsWith('/skills/code/SKILL.md'))
      .length,
    0,
  )
})

test('a tree link on a branch whose name contains slashes resolves that branch', async () => {
  const remote = fixture()
  const commit = remote.responses.get(`${apiBase}/commits/main`)
  assert.ok(commit)
  const missing = () => Response.json({ message: 'No commit' }, { status: 404 })
  remote.responses.set(`${apiBase}/commits/feature`, missing)
  remote.responses.set(`${apiBase}/commits/feature%2Fnew`, commit)
  const tree = await remote.resolve(
    'https://github.com/acme/skills/tree/feature/new/skills/web',
  )
  assert.deepEqual(
    tree.skills.map(({ source, name }) => ({ source, name })),
    [{ source: 'acme/skills/skills/web#feature%2Fnew', name: 'Web Design' }],
  )
  for (const ref of ['gone', 'gone%2Fskills', 'gone%2Fskills%2Fweb'])
    remote.responses.set(`${apiBase}/commits/${ref}`, missing)
  await assert.rejects(
    remote.resolve('https://github.com/acme/skills/tree/gone/skills/web'),
    { status: 404 },
  )
})

test('a tree link with many path segments spends at most eight GitHub API calls', async () => {
  const remote = fixture()
  const missing = () => Response.json({ message: 'No commit' }, { status: 404 })
  const segments = Array.from({ length: 50 }, (_, index) => `d${index}`)
  for (let taken = 1; taken <= segments.length; taken++)
    remote.responses.set(
      `${apiBase}/commits/${encodeURIComponent(segments.slice(0, taken).join('/'))}`,
      missing,
    )
  await assert.rejects(
    remote.resolve(`https://github.com/acme/skills/tree/${segments.join('/')}`),
    { status: 422, message: /GitHub API limit/ },
  )
  assert.equal(
    remote.requests.filter(({ url }) => url.startsWith(apiBase)).length,
    limits.apiRequests,
  )
  assert.equal(limits.apiRequests, 8)
})

test('deduplicates identical paths without hiding distinct skills with colliding names', async () => {
  const remote = fixture({ 'one/SKILL.md': webSkill, 'two/SKILL.md': webSkill })
  remote.responses.set(`${apiBase}/git/trees/${commitSha}?recursive=1`, () =>
    Response.json({
      truncated: false,
      tree: [
        treeEntry('two/SKILL.md'),
        treeEntry('one/SKILL.md'),
        treeEntry('one/SKILL.md'),
      ],
    }),
  )
  const result = await remote.resolve('acme/skills')
  assert.deepEqual(
    result.skills.map(({ source }) => source),
    ['acme/skills/one', 'acme/skills/two'],
  )
  assert.equal(remote.requests.length, 5)
  await assert.rejects(
    remote.resolve('https://skills.sh/acme/skills/web-design'),
    { status: 400, message: /more than one directory/ },
  )
})

test('honors root skill priority and explicit full depth discovery', async () => {
  const remote = fixture({
    'SKILL.md': webSkill,
    'skills/code/SKILL.md': codeSkill,
  })
  assert.equal((await remote.resolve('acme/skills')).skills.length, 1)
  assert.equal(
    (await remote.resolve('npx skills add acme/skills --full-depth')).skills
      .length,
    2,
  )
})

test('hides internal skills unless explicitly selected', async () => {
  const remote = fixture({
    'SKILL.md':
      '---\nname: Private Helper\ndescription: Internal helper\nmetadata:\n  internal: true\n---\n',
  })
  await assert.rejects(remote.resolve('acme/skills'), {
    status: 422,
    message: /internal skills/,
  })
  assert.equal(
    (
      await remote.resolve(
        'npx skills add acme/skills --skill "Private Helper"',
      )
    ).skills[0]?.name,
    'Private Helper',
  )
})

test('rejects malformed frontmatter rather than fabricating metadata', async () => {
  const invalid = [
    '# A skill without frontmatter',
    '---\nname: Incomplete\n',
    '---\nname: yes\n---\n',
    '---\nname: 123\ndescription: Example\n---\n',
    '---\nname: Good\ndescription: false\n---\n',
    '---\nname: Good\nname: Duplicate\ndescription: Example\n---\n',
    '---\nname: [broken\ndescription: Example\n---\n',
    '---\n- name\n- description\n---\n',
    '---js\nprocess.exit()\n---\n',
    '---\nname: !!js/function "evil"\ndescription: Example\n---\n',
    '---\nname: "\\u001b[31mhidden"\ndescription: Example\n---\n',
    '---\nname: -unsafe\ndescription: Example\n---\n',
    '---\nname: "*"\ndescription: Example\n---\n',
    `---\nname: ${'a'.repeat(257)}\ndescription: Example\n---\n`,
    `---\nname: Good\ndescription: ${'a'.repeat(8193)}\n---\n`,
    `---\nname: Good\ndescription: Example\nunused: ${'a'.repeat(limits.frontmatterBytes)}\n---\n`,
    '---\nname: Good\ndescription: Example\nmetadata: [invalid]\n---\n',
  ]
  for (const content of invalid)
    await assert.rejects(
      fixture({ 'SKILL.md': content }).resolve('acme/skills'),
      { name: 'ResolveError', status: 422 },
    )
})

test('supports BOM CRLF quoted text and literal block descriptions', async () => {
  const remote = fixture({
    'SKILL.md':
      '\uFEFF---\r\nname: "Design: Review"\r\ndescription: |\r\n  First line\r\n  Second line\r\n---\r\n',
  })
  const result = await remote.resolve('acme/skills')
  assert.equal(result.skills[0]?.name, 'Design: Review')
  assert.equal(result.skills[0]?.description, 'First line\nSecond line\n')
})

test('rejects aliases that exceed the YAML expansion budget', async () => {
  const content =
    '---\nname: Good\ndescription: Good\na: &a [one, two, three, four, five, six, seven, eight, nine, ten]\nb: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]\nc: [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]\n---\n'
  await assert.rejects(
    fixture({ 'SKILL.md': content }).resolve('acme/skills'),
    { status: 422, message: /YAML/ },
  )
})

test('reports private inaccessible missing and rate limited sources explicitly', async () => {
  const cases = [
    {
      response: () => Response.json({ private: true, default_branch: 'main' }),
      status: 400,
    },
    { response: () => new Response('', { status: 404 }), status: 404 },
    { response: () => new Response('', { status: 401 }), status: 403 },
    { response: () => new Response('', { status: 403 }), status: 403 },
    {
      response: () =>
        new Response('', {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0' },
        }),
      status: 429,
    },
    { response: () => new Response('', { status: 429 }), status: 429 },
    { response: () => new Response('', { status: 503 }), status: 502 },
    { response: () => new Response('not json'), status: 502 },
    { response: () => Response.json({ default_branch: 'main' }), status: 502 },
  ]
  for (const { response, status } of cases) {
    const remote = fixture()
    remote.responses.set(apiBase, response)
    await assert.rejects(remote.resolve('acme/skills'), { status })
    assert.equal(remote.requests.length, 1)
  }
})

test('refuses redirects without contacting their destination', async () => {
  for (const destination of [
    'https://evil.test/private',
    'http://127.0.0.1/internal',
    'https://api.github.com/repos/moved/skills',
  ]) {
    const remote = fixture()
    remote.responses.set(
      apiBase,
      () =>
        new Response(null, { status: 302, headers: { location: destination } }),
    )
    await assert.rejects(remote.resolve('acme/skills'), {
      status: 422,
      message: /redirect/,
    })
    assert.deepEqual(
      remote.requests.map(({ url }) => url),
      [apiBase],
    )
  }
})

test('fails on malformed truncated empty and overlimit trees', async () => {
  const cases = [
    { tree: { truncated: false, tree: [] }, status: 422 },
    { tree: { truncated: true, tree: [treeEntry('SKILL.md')] }, status: 422 },
    { tree: { tree: [] }, status: 502 },
    { tree: { truncated: false, tree: [{ path: 'SKILL.md' }] }, status: 502 },
    {
      tree: { truncated: false, tree: [treeEntry('../SKILL.md')] },
      status: 422,
    },
    {
      tree: {
        truncated: false,
        tree: [{ ...treeEntry('SKILL.md'), size: limits.skillBytes + 1 }],
      },
      status: 422,
    },
    {
      tree: {
        truncated: false,
        tree: Array.from({ length: 101 }, (_, index) =>
          treeEntry(`skills/${index}/SKILL.md`),
        ),
      },
      status: 422,
    },
  ]
  for (const { tree, status } of cases) {
    const remote = fixture()
    remote.responses.set(`${apiBase}/git/trees/${commitSha}?recursive=1`, () =>
      Response.json(tree),
    )
    await assert.rejects(remote.resolve('acme/skills'), { status })
    assert.equal(remote.requests.length, 3)
  }
})

test('ignores symlinks generated directories and lookalike filenames', async () => {
  const remote = fixture({ 'skills/web/SKILL.md': webSkill })
  remote.responses.set(`${apiBase}/git/trees/${commitSha}?recursive=1`, () =>
    Response.json({
      truncated: false,
      tree: [
        treeEntry('skills/web/SKILL.md'),
        { ...treeEntry('symlink/SKILL.md'), mode: '120000' },
        treeEntry('node_modules/pkg/SKILL.md'),
        treeEntry('dist/pkg/SKILL.md'),
        treeEntry('skills/NOT-SKILL.md'),
      ],
    }),
  )
  assert.equal((await remote.resolve('acme/skills')).skills.length, 1)
  assert.equal(remote.requests.length, 4)
})

test('bounds metadata bytes using both headers and streamed content', async () => {
  for (const response of [
    () =>
      new Response(webSkill, {
        headers: { 'content-length': String(limits.skillBytes + 1) },
      }),
    () => new Response('a'.repeat(limits.skillBytes + 1)),
  ]) {
    const remote = fixture({ 'SKILL.md': webSkill })
    remote.responses.set(`${rawBase}/SKILL.md`, response)
    await assert.rejects(remote.resolve('acme/skills'), {
      status: 422,
      message: /size limit/,
    })
  }
})

test('accepts the maximum skill count and keeps requests within its budget', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 100 }, (_, index) => [
      `skills/skill-${index}/SKILL.md`,
      codeSkill,
    ]),
  )
  const remote = fixture(files)
  const result = await remote.resolve('acme/skills')
  assert.equal(result.skills.length, 100)
  assert.equal(new Set(result.skills.map(({ source }) => source)).size, 100)
  assert.equal(remote.requests.length, 103)
})

test('bounds aggregate bytes even when individual skills fit their limits', async () => {
  const files = Object.fromEntries(
    Array.from({ length: 35 }, (_, index) => [
      `skills/skill-${index}/SKILL.md`,
      codeSkill + 'a'.repeat(250 * 1024),
    ]),
  )
  const remote = fixture(files)
  await assert.rejects(remote.resolve('acme/skills'), {
    status: 422,
    message: /metadata size limit/,
  })
  assert.ok(remote.requests.length <= 38)
})

test('fails on invalid commit hashes and missing raw skill files', async () => {
  const malformed = fixture()
  malformed.responses.set(
    `${apiBase}/commits/main`,
    () => new Response('not-a-commit-sha'),
  )
  await assert.rejects(malformed.resolve('acme/skills'), {
    status: 502,
    message: /commit metadata/,
  })
  assert.equal(malformed.requests.length, 2)
  const missing = fixture({ 'SKILL.md': webSkill })
  missing.responses.set(
    `${rawBase}/SKILL.md`,
    () => new Response('', { status: 404 }),
  )
  await assert.rejects(missing.resolve('acme/skills'), { status: 404 })
  assert.equal(missing.requests.length, 4)
})

test('reports network failures and supports caller cancellation without fallback', async () => {
  const networkFailure = createSkillsResolver(async () => {
    throw new TypeError('Failed to fetch')
  })
  await assert.rejects(networkFailure('acme/skills'), {
    status: 502,
    message: /network connection/,
  })
  const remote = fixture()
  await assert.rejects(
    remote.resolve('acme/skills', { signal: AbortSignal.abort() }),
    { status: 499 },
  )
  assert.equal(remote.requests.length, 0)
})

test('bounds a stalled network request and a stalled response body', async () => {
  const keepAlive = delay(500)
  const stalledFetch = createSkillsResolver(() => new Promise(() => {}), 10)
  await assert.rejects(stalledFetch('acme/skills'), { status: 504 })
  let cancelled = false
  const stalledBody = createSkillsResolver(
    async () =>
      new Response(
        new ReadableStream({
          cancel() {
            cancelled = true
          },
        }),
      ),
    10,
  )
  await assert.rejects(stalledBody('acme/skills'), { status: 504 })
  assert.equal(cancelled, true)
  await keepAlive
})

test('a configured token authenticates GitHub API reads only', async () => {
  const { fetcher, requests } = fixture()
  await createSkillsResolver(fetcher, 20_000, 'ghp_test_token')('acme/skills')
  const sent = (url: string) =>
    new Headers(requests.find((item) => item.url === url)?.init?.headers).get(
      'authorization',
    )
  assert.equal(sent(apiBase), 'Bearer ghp_test_token')
  assert.equal(sent(`${rawBase}/skills/web/SKILL.md`), null)
  const anonymous = fixture()
  await anonymous.resolve('acme/skills')
  assert.ok(
    anonymous.requests.every(
      (item) => !new Headers(item.init?.headers).has('authorization'),
    ),
  )
})

test('a rejected server token is reported as a configuration problem', async () => {
  const { fetcher, responses } = fixture()
  responses.set(apiBase, () => new Response('Bad credentials', { status: 401 }))
  await assert.rejects(
    createSkillsResolver(fetcher, 20_000, 'ghp_revoked')('acme/skills'),
    /rejected this server’s access token/,
  )
})
