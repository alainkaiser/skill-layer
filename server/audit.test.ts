import assert from 'node:assert/strict'
import fs, {
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { parseAuditReport } from '../shared/audit.js'
import { auditSummary } from '../shared/audit-summary.js'
import { findingPrompt } from '../shared/fix-prompt.js'
import { nameResolution } from '../shared/harnesses.js'
import { auditSkills, parseAuditRequest } from './audit.js'
import { formatAuditReport } from './audit-text.js'
import { linkedPaths } from './skill-metadata.js'

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'skill-layer-audit-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const home = join(base, 'home')
  const project = join(base, 'project')
  await mkdir(home)
  await mkdir(project)
  async function skill(
    root: string,
    name: string,
    body = 'Original guidance',
    declaredName = name,
  ) {
    const directory = join(root, name)
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, 'SKILL.md'),
      `---\nname: ${declaredName}\ndescription: Example skill\n---\n${body}\n`,
    )
    return directory
  }
  const scan = (
    input: Parameters<typeof auditSkills>[0] = {},
    options: Parameters<typeof auditSkills>[1] = {},
  ) => auditSkills(input, { home, systemRoots: [], ...options })
  return { base, home, project, skill, scan }
}

test('shared links and hardlinks are not reported as independent copies', async (t) => {
  const { home, skill, scan } = await fixture(t)
  const source = await skill(join(home, '.agents/skills'), 'design')
  await mkdir(join(home, '.claude/skills'), { recursive: true })
  await symlink(source, join(home, '.claude/skills/design'), 'dir')
  const hardlink = join(home, '.cursor/skills/design')
  await mkdir(hardlink, { recursive: true })
  await link(join(source, 'SKILL.md'), join(hardlink, 'SKILL.md'))
  const before = await readFile(join(source, 'SKILL.md'), 'utf8')
  const report = parseAuditReport(await scan())
  assert.equal(report.entries.length, 3)
  assert.deepEqual(
    report.findings.map((finding) => finding.kind),
    ['shared'],
  )
  assert.equal(report.findings[0].entryIds.length, 3)
  assert.equal(report.issues.length, 0)
  assert.equal(await readFile(join(source, 'SKILL.md'), 'utf8'), before)
  assert.ok(!JSON.stringify(report).includes('Original guidance'))
})

test('matching definitions and drifted same-name skills have distinct findings', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'design')
  await skill(join(home, '.cursor/skills'), 'design')
  await skill(join(home, '.agents/skills'), 'deploy')
  await skill(join(home, '.claude/skills'), 'deploy', 'Different guidance')
  const report = await scan()
  assert.deepEqual(
    report.findings
      .map(({ kind, name }) => ({ kind, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [
      { kind: 'conflict', name: 'deploy' },
      { kind: 'matching', name: 'design' },
    ],
  )
})

test('Claude precedence is tied to folder names and never inferred for Codex', async (t) => {
  const { home, project, skill, scan } = await fixture(t)
  await skill(
    join(home, '.claude/skills'),
    'deploy',
    'Personal',
    'personal-deploy',
  )
  await skill(
    join(project, '.claude/skills'),
    'deploy',
    'Project',
    'project-deploy',
  )
  await skill(join(home, '.agents/skills'), 'review')
  await skill(join(project, '.agents/skills'), 'review', 'Project review')
  const report = await scan({ projectPath: project })
  const overrides = report.findings.filter(
    (finding) => finding.kind === 'claude-precedence',
  )
  assert.equal(overrides.length, 1)
  assert.equal(overrides[0].name, 'deploy')
  await skill(join(home, '.claude/skills/synced/account'), 'deploy', 'Synced')
  const withSynced = await scan({ projectPath: project })
  const ordered = withSynced.findings
    .find((finding) => finding.kind === 'claude-precedence')
    ?.entryIds.map(
      (id) => withSynced.entries.find((entry) => entry.id === id)?.name,
    )
  assert.deepEqual(ordered, ['personal-deploy', 'project-deploy', 'deploy'])
  assert.equal(
    report.findings.find((finding) => finding.name === 'review')?.kind,
    'conflict',
  )
  assert.equal(report.roots.length, 10)
})

test('broken links and cycles are reported without claiming missing coverage', async (t) => {
  const { home, skill, scan } = await fixture(t)
  const root = join(home, '.agents/skills')
  const bad = await skill(root, 'bad')
  await writeFile(
    join(bad, 'SKILL.md'),
    '---\nname: [broken\n---\nprivate body',
  )
  await symlink(join(home, 'absent'), join(root, 'broken'), 'dir')
  await symlink(root, join(root, 'cycle'), 'dir')
  await writeFile(join(home, 'README.md'), 'Not a skill')
  await symlink(join(home, 'README.md'), join(root, 'README.md'))
  const report = await scan()
  assert.deepEqual(
    new Set(report.issues.map((issue) => issue.kind)),
    new Set(['broken-link', 'cycle', 'metadata']),
  )
  assert.equal(
    report.roots.find((root) => root.location === 'agents')?.status,
    'scanned',
  )
  assert.equal(
    report.roots.filter((root) => root.status === 'missing').length,
    4,
  )
  assert.ok(!JSON.stringify(report).includes('private body'))
})

test('scan stays in known and nested project roots and skips skill resources and hidden folders', async (t) => {
  const { home, project, skill, scan } = await fixture(t)
  const root = join(home, '.agents/skills')
  const parent = await skill(root, 'real')
  await skill(join(parent, 'resources'), 'not-a-separate-skill')
  await skill(join(root, '.hidden'), 'excluded')
  await skill(join(root, 'node_modules'), 'excluded')
  await skill(join(home, 'somewhere-else'), 'excluded')
  await skill(join(project, 'node_modules/pkg/.agents/skills'), 'excluded')
  await skill(join(project, '.hidden/.agents/skills'), 'excluded')
  await skill(join(project, 'nested/.agents/skills'), 'nested-project-skill')
  await skill(join(root, 'category'), 'nested-skill')
  const report = await scan({ projectPath: project })
  assert.deepEqual(report.entries.map((entry) => entry.name).sort(), [
    'nested-project-skill',
    'nested-skill',
    'real',
  ])
  const nested = report.entries.find(
    (entry) => entry.name === 'nested-project-skill',
  )
  assert.equal(
    report.roots.find((root) => root.id === nested?.rootId)?.scope,
    'nested',
  )
  assert.deepEqual(
    nested?.visibility.map(({ harness, state }) => [harness, state]),
    [
      ['claude', 'not-listed'],
      ['codex', 'conditional'],
      ['grok-build', 'conditional'],
      ['grok-build-cli', 'not-listed'],
    ],
  )
  assert.equal(report.nestedSearch.status, 'complete')
})

test('oversized definitions and excessive nesting report incomplete coverage', async (t) => {
  const { home, skill, scan } = await fixture(t)
  const huge = await skill(join(home, '.agents/skills'), 'huge')
  await writeFile(join(huge, 'SKILL.md'), 'x'.repeat(262_145))
  await skill(join(home, '.cursor/skills/a/b/c/d/e/f/g/h/i'), 'too-deep')
  const report = await scan()
  assert.equal(report.entries.length, 0)
  assert.equal(
    report.issues.filter((issue) => issue.kind === 'limit').length,
    2,
  )
  assert.equal(
    report.roots.filter((root) => root.status === 'partial').length,
    2,
  )
})

test('request validation rejects arbitrary root overrides and relative or nonexistent projects', async (t) => {
  const { home } = await fixture(t)
  for (const value of [
    null,
    [],
    { roots: ['/'] },
    { projectPath: '../outside' },
    { projectPath: 4 },
    { projectPath: '/bad\0path' },
  ])
    assert.throws(() => parseAuditRequest(value))
  assert.deepEqual(parseAuditRequest({ projectPath: '' }), {})
  assert.deepEqual(parseAuditRequest({ projectPath: '~/project' }), {
    projectPath: '~/project',
  })
  await assert.rejects(
    auditSkills({ projectPath: join(home, 'absent') }, { home }),
    /existing project folder/,
  )
  await assert.rejects(
    auditSkills({ projectPath: home }, { home }),
    /separate from your home/,
  )
  await assert.rejects(auditSkills({}, { home, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
})

test('a known root that is a regular file is reported as incomplete', async (t) => {
  const { home, scan } = await fixture(t)
  await mkdir(join(home, '.codex'))
  await writeFile(join(home, '.codex/skills'), 'Not a folder')
  const report = await scan()
  assert.equal(
    report.roots.find((root) => root.location === 'codex')?.status,
    'partial',
  )
  assert.equal(report.issues[0].kind, 'unsafe-file')
})

test('skill definitions are checked before excluding dependency and build folders', async (t) => {
  const { home, skill, scan } = await fixture(t)
  const names = ['build', 'dist', 'vendor', 'node_modules', '__pycache__']
  for (const name of names) await skill(join(home, '.agents/skills'), name)
  await skill(join(home, '.claude/skills'), 'build', 'Other instructions')
  await skill(join(home, '.cursor/skills/node_modules'), 'not-a-skill-root')
  const report = await scan()
  assert.deepEqual(
    report.entries.map((entry) => entry.name).sort(),
    [...names, 'build'].sort(),
  )
  assert.equal(
    report.findings.find((finding) => finding.name === 'build')?.kind,
    'conflict',
  )
  // Underscores are valid folder names but outside the Agent Skills name format.
  assert.deepEqual(
    report.issues.map((issue) => [
      issue.kind,
      report.entries.find((entry) => entry.id === issue.entryId)?.name,
    ]),
    [
      ['portability', '__pycache__'],
      ['portability', 'node_modules'],
    ],
  )
})

test('content groups distinguish matching copies within a conflict without exposing hashes', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'tdd')
  await skill(join(home, '.claude/skills'), 'tdd')
  await skill(join(home, '.cursor/skills'), 'tdd', 'Other instructions')
  const report = parseAuditReport(await scan())
  const [canonical, copy, different] = report.entries
  assert.equal(canonical.contentGroup, copy.contentGroup)
  assert.notEqual(canonical.contentGroup, different.contentGroup)
  assert.deepEqual(
    report.findings.map((finding) => finding.kind),
    ['conflict'],
  )
  assert.ok(
    report.entries.every(
      (entry) => !('digest' in entry) && !('identity' in entry),
    ),
  )
  assert.ok(!JSON.stringify(report).includes('Other instructions'))
  const invalid = structuredClone(report)
  Reflect.deleteProperty(invalid.entries[0], 'contentGroup')
  assert.throws(() => parseAuditReport(invalid), /invalid audit text/)
})

test('folder and metadata name mismatches are reported without dropping skills', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'deploy', 'Guidance', 'deploy-a')
  await skill(join(home, '.cursor/skills'), 'deploy', 'Guidance', 'deploy-b')
  const report = await scan()
  assert.equal(report.entries.length, 2)
  assert.equal(report.issues.length, 2)
  assert.ok(
    report.issues.every(
      (issue) =>
        issue.kind === 'metadata' &&
        issue.message.includes('differs from folder'),
    ),
  )
  assert.ok(report.roots.every((root) => root.status !== 'partial'))
})

test('file links share regular definitions while unreadable definitions remain incomplete', async (t) => {
  const { home, skill, scan } = await fixture(t)
  const source = await skill(join(home, '.agents/skills'), 'design')
  const root = join(home, '.claude/skills')
  await mkdir(join(root, 'design'), { recursive: true })
  await symlink(join(source, 'SKILL.md'), join(root, 'design/SKILL.md'))
  let report = await scan()
  assert.deepEqual(
    report.findings.map((finding) => finding.kind),
    ['shared'],
  )
  assert.equal(report.issues.length, 0)
  assert.equal(report.entries[0].target, report.entries[1].target)
  await mkdir(join(root, 'broken'))
  await symlink(join(home, 'absent'), join(root, 'broken/SKILL.md'))
  await mkdir(join(root, 'special/SKILL.md'), { recursive: true })
  await writeFile(join(home, 'large.md'), 'x'.repeat(262_145))
  await mkdir(join(root, 'large'))
  await symlink(join(home, 'large.md'), join(root, 'large/SKILL.md'))
  report = await scan()
  assert.deepEqual(
    new Set(report.issues.map((issue) => issue.kind)),
    new Set(['unreadable', 'unsafe-file', 'limit']),
  )
  assert.equal(
    report.roots.find((root) => root.location === 'claude')?.status,
    'partial',
  )
})

test('unknown file identifiers do not merge independent definitions', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'design')
  await skill(join(home, '.claude/skills'), 'design')
  const lstat = fs.lstat
  const openFile = fs.open
  const inspecting = t.mock.method(
    fs,
    'lstat',
    async (path: Parameters<typeof fs.lstat>[0]) => {
      const info = await lstat(path)
      info.ino = 0
      return info
    },
  )
  const opening = t.mock.method(
    fs,
    'open',
    async (...args: Parameters<typeof fs.open>) => {
      const handle = await openFile(...args)
      const stat = handle.stat.bind(handle)
      t.mock.method(handle, 'stat', async () => {
        const info = await stat()
        info.ino = 0
        return info
      })
      return handle
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    inspecting.mock.restore()
    opening.mock.restore()
    syncBuiltinESMExports()
  })
  const report = await scan()
  assert.deepEqual(
    report.findings.map((finding) => finding.kind),
    ['matching'],
  )
  assert.equal(report.issues.length, 0)
})

test('time limits retain collected results and identify unchecked roots', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'first')
  await skill(join(home, '.cursor/skills'), 'later')
  const deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  const openFile = fs.open
  const opening = t.mock.method(
    fs,
    'open',
    async (...args: Parameters<typeof fs.open>) => {
      const handle = await openFile(...args)
      const close = handle.close.bind(handle)
      t.mock.method(handle, 'close', async () => {
        await close()
        deadline.abort(new DOMException('Timed out', 'TimeoutError'))
      })
      return handle
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    opening.mock.restore()
    syncBuiltinESMExports()
  })
  const report = parseAuditReport(await scan())
  assert.deepEqual(
    report.entries.map((entry) => entry.name),
    ['first'],
  )
  assert.ok(
    report.issues.some(
      (issue) => issue.kind === 'limit' && issue.message.includes('20-second'),
    ),
  )
  assert.equal(
    report.roots.find((root) => root.location === 'cursor')?.status,
    'partial',
  )
  await assert.rejects(auditSkills({}, { home, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
})

test('a large root cannot starve ordinary skills in later roots', async (t) => {
  const { home, skill, scan } = await fixture(t)
  for (let index = 0; index < 5001; index++)
    await mkdir(join(home, '.agents/skills', `empty-${index}`), {
      recursive: true,
    })
  await skill(join(home, '.claude/skills'), 'normal')
  const report = parseAuditReport(await scan())
  assert.deepEqual(
    report.entries.map((entry) => entry.name),
    ['normal'],
  )
  const status = Object.fromEntries(
    report.roots.map((root) => [root.location, root.status]),
  )
  assert.deepEqual(status, {
    agents: 'partial',
    claude: 'scanned',
    codex: 'missing',
    cursor: 'missing',
    grok: 'missing',
  })
  assert.deepEqual(
    report.issues.map((issue) => [issue.kind, issue.rootId]),
    [['limit', report.roots[0].id]],
  )
  assert.match(report.issues[0].message, /5,000-entry limit/)
})

test('parent roots up to the repository and nested project roots follow documented scope', async (t) => {
  const { base, skill, scan } = await fixture(t)
  const repository = join(base, 'repo')
  const project = join(repository, 'packages/app')
  await mkdir(join(repository, '.git'), { recursive: true })
  await mkdir(project, { recursive: true })
  await skill(join(repository, '.claude/skills'), 'repo-claude')
  await skill(join(repository, '.agents/skills'), 'repo-agents')
  await skill(join(repository, '.grok/skills'), 'repo-grok')
  await skill(join(base, '.claude/skills'), 'above-repository')
  await skill(join(project, '.claude/skills'), 'app-claude')
  await skill(join(project, 'apps/web/.cursor/skills'), 'web-cursor')
  await skill(join(project, 'apps/web/.claude/skills'), 'web-claude')
  await skill(join(project, 'apps/web/.grok/skills'), 'web-grok')
  const report = parseAuditReport(await scan({ projectPath: project }))
  assert.equal(report.repositoryRoot, await realpath(repository))
  assert.deepEqual(
    report.roots
      .filter((root) => root.scope === 'parent')
      .map((root) => root.label),
    [
      'Parent · repo/packages/.claude/skills',
      'Parent · repo/packages/.agents/skills',
      'Parent · repo/packages/.grok/skills',
      'Parent · repo/.claude/skills',
      'Parent · repo/.agents/skills',
      'Parent · repo/.grok/skills',
    ],
  )
  const states = (name: string) =>
    report.entries
      .find((entry) => entry.name === name)
      ?.visibility.map((item) => `${item.harness}:${item.state}`)
  assert.equal(
    report.entries.some((entry) => entry.name === 'above-repository'),
    false,
  )
  assert.deepEqual(states('repo-claude'), [
    'claude:expected',
    'codex:not-listed',
    'grok-build:not-listed',
    'grok-build-cli:not-listed',
  ])
  assert.deepEqual(states('repo-agents'), [
    'claude:not-listed',
    'codex:expected',
    'grok-build:not-listed',
    'grok-build-cli:not-listed',
  ])
  assert.deepEqual(states('repo-grok'), [
    'claude:not-listed',
    'codex:not-listed',
    'grok-build:not-listed',
    'grok-build-cli:expected',
  ])
  assert.deepEqual(states('app-claude'), [
    'claude:expected',
    'codex:not-listed',
    'grok-build:expected',
    'grok-build-cli:expected',
  ])
  assert.deepEqual(states('web-cursor'), [
    'claude:not-listed',
    'codex:not-listed',
    'grok-build:conditional',
    'grok-build-cli:not-listed',
  ])
  assert.deepEqual(states('web-claude'), [
    'claude:conditional',
    'codex:not-listed',
    'grok-build:not-listed',
    'grok-build-cli:not-listed',
  ])
  assert.deepEqual(states('web-grok'), [
    'claude:not-listed',
    'codex:not-listed',
    'grok-build:not-listed',
    'grok-build-cli:conditional',
  ])
  const reason = (name: string, harness: string) =>
    report.entries
      .find((entry) => entry.name === name)
      ?.visibility.find((item) => item.harness === harness)?.reason
  assert.match(reason('web-cursor', 'grok-build') ?? '', /apps\/web/)
  assert.match(reason('web-grok', 'grok-build-cli') ?? '', /apps\/web/)
})

test('Grok Build and the Grok Build CLI read their own documented folders', async (t) => {
  const { home, project, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'user-agents')
  await skill(join(home, '.claude/skills'), 'user-claude')
  await skill(join(home, '.codex/skills'), 'user-codex')
  await skill(join(home, '.cursor/skills'), 'user-cursor')
  await skill(join(home, '.grok/skills'), 'user-grok')
  await skill(join(project, '.agents/skills'), 'project-agents')
  await skill(join(project, '.claude/skills'), 'project-claude')
  await skill(join(project, '.codex/skills'), 'project-codex')
  await skill(join(project, '.cursor/skills'), 'project-cursor')
  await skill(join(project, '.grok/skills'), 'project-grok')
  const report = parseAuditReport(await scan({ projectPath: project }))
  const states = Object.fromEntries(
    report.entries.map((entry) => [
      entry.name,
      entry.visibility.map((item) => item.state).join(' '),
    ]),
  )
  assert.deepEqual(states, {
    'user-agents': 'not-listed expected expected expected',
    'user-claude': 'expected not-listed expected expected',
    'user-codex': 'not-listed expected expected not-listed',
    'user-cursor': 'not-listed not-listed expected not-listed',
    'user-grok': 'not-listed not-listed not-listed expected',
    'project-agents': 'not-listed expected expected not-listed',
    'project-claude': 'expected not-listed expected expected',
    'project-codex': 'not-listed expected expected not-listed',
    'project-cursor': 'not-listed not-listed expected not-listed',
    'project-grok': 'not-listed not-listed not-listed expected',
  })
})

test('Codex reads its older .codex folders and skills up to six folders deep', async (t) => {
  const { home, project, skill, scan } = await fixture(t)
  await skill(join(home, '.codex/skills'), 'user-codex')
  await skill(join(project, '.codex/skills'), 'project-codex')
  await skill(join(home, '.codex/skills'), 'group/grouped', 'Body', 'grouped')
  await skill(
    join(project, '.agents/skills'),
    'a/b/c/d/e/six-deep',
    'Body',
    'six-deep',
  )
  await skill(
    join(project, '.agents/skills'),
    'a/b/c/d/e/f/seven-deep',
    'Body',
    'seven-deep',
  )
  const report = parseAuditReport(await scan({ projectPath: project }))
  const codex = (name: string) => {
    const item = report.entries
      .find((entry) => entry.name === name)
      ?.visibility.find((visibility) => visibility.harness === 'codex')
    return item && [item.state, item.reason]
  }
  assert.equal(codex('user-codex')?.[0], 'expected')
  assert.equal(codex('project-codex')?.[0], 'expected')
  assert.equal(codex('grouped')?.[0], 'expected')
  assert.equal(codex('six-deep')?.[0], 'expected')
  assert.deepEqual(codex('seven-deep'), [
    'not-listed',
    'Codex looks only 6 folders deep',
  ])
})

test('Grok Build CLI frontmatter rules differ from Claude Code and Grok Build', async (t) => {
  const { home, scan } = await fixture(t)
  async function write(root: string, name: string, fields: string) {
    const directory = join(home, root, name)
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, 'SKILL.md'),
      `---\nname: ${name.split('/').at(-1)}\ndescription: Example\n${fields}---\nBody\n`,
    )
  }
  await write('.grok/skills', 'hidden', 'user-invocable: false\n')
  await write('.claude/skills', 'loose', 'user-invocable: yes\n')
  await write(
    '.grok/skills',
    'scoped',
    'paths: src/**\ndisable-model-invocation: true\n',
  )
  await write('.agents/skills', 'legacy', 'globs: src/**\n')
  await write('.grok/skills', 'category/deep', '')
  const report = parseAuditReport(await scan())
  const tool = (name: string, harness: string) => {
    const item = report.entries
      .find((entry) => entry.name === name)
      ?.visibility.find((visibility) => visibility.harness === harness)
    return item && [item.state, item.reason, item.note]
  }
  assert.deepEqual(tool('hidden', 'grok-build-cli'), [
    'disabled',
    'user-invocable isn’t true, which hides it from you and the model',
    '',
  ])
  assert.equal(tool('loose', 'claude')?.[0], 'expected')
  assert.equal(tool('loose', 'grok-build')?.[0], 'expected')
  assert.equal(tool('loose', 'grok-build-cli')?.[0], 'disabled')
  assert.deepEqual(tool('scoped', 'grok-build-cli'), [
    'expected',
    'User skills',
    'Manual only (disable-model-invocation); Hidden until a matching file is touched',
  ])
  assert.equal(
    tool('legacy', 'grok-build')?.[2],
    'Surfaced only for matching paths',
  )
  assert.deepEqual(tool('legacy', 'grok-build-cli'), [
    'expected',
    'User skills',
    '',
  ])
  assert.deepEqual(tool('deep', 'grok-build-cli'), [
    'unknown',
    'Nested folder layout isn’t documented',
    '',
  ])
})

test('explicit Codex and Claude settings mark disabled or manual copies', async (t) => {
  const { base, home, project, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'off-in-codex')
  // The configured path reaches the skill through a linked folder.
  await symlink(home, join(base, 'home-alias'), 'dir')
  const off = join(base, 'home-alias/.agents/skills/off-in-codex')
  await skill(join(home, '.claude/skills'), 'deploy')
  await skill(join(home, '.claude/skills'), 'manual')
  await skill(join(home, '.claude/skills'), 'denied')
  await mkdir(join(home, '.codex'))
  await writeFile(
    join(home, '.codex/config.toml'),
    `model = "x"\n\n[[skills.config]]\npath = ${JSON.stringify(join(off, 'SKILL.md'))}\nenabled = false # off\n\n[[skills.config]]\npath = "/elsewhere/SKILL.md"\nenabled = true\n`,
  )
  await writeFile(
    join(home, '.claude/settings.json'),
    JSON.stringify({
      skillOverrides: { deploy: 'off', manual: 'name-only' },
      permissions: { deny: ['Skill(denied)', 'Skill(weird:*)'] },
    }),
  )
  await mkdir(join(project, '.claude'))
  await writeFile(
    join(project, '.claude/settings.local.json'),
    JSON.stringify({ skillOverrides: { manual: 'user-invocable-only' } }),
  )
  const report = parseAuditReport(await scan({ projectPath: project }))
  const claude = (name: string) =>
    report.entries.find((entry) => entry.name === name)?.visibility[0]
  assert.deepEqual(
    report.entries.find((entry) => entry.name === 'off-in-codex')
      ?.visibility[1],
    {
      harness: 'codex',
      state: 'disabled',
      reason: 'enabled = false in ~/.codex/config.toml',
      note: '',
    },
  )
  assert.equal(claude('deploy')?.state, 'disabled')
  // Claude Code documents key-level precedence; object merging is not documented.
  assert.match(
    claude('deploy')?.reason ?? '',
    /~\/\.claude\/settings\.json; a higher-precedence settings file also defines skillOverrides$/,
  )
  assert.equal(claude('manual')?.state, 'expected')
  assert.match(
    claude('manual')?.note ?? '',
    /^Manual only \(skillOverrides in .*settings\.local\.json\)$/,
  )
  assert.match(claude('denied')?.note ?? '', /Skill\(denied\)/)
  assert.deepEqual(
    report.settings.map((source) => [source.harness, source.status]),
    [
      ['codex', 'read'],
      ['claude', 'read'],
      ['claude', 'missing'],
      ['claude', 'partial'],
    ],
  )
})

test('Codex applies skill rules in order, by name or by path', async (t) => {
  const { home, project, skill, scan } = await fixture(t)
  await mkdir(join(project, '.git'))
  await skill(join(home, '.agents/skills'), 'named')
  const projectNamed = await skill(join(project, '.agents/skills'), 'named')
  const order = await skill(join(project, '.agents/skills'), 'order')
  await skill(join(project, '.agents/skills'), 'alias-folder', 'Body', 'alias')
  const healthy = await skill(join(project, '.agents/skills'), 'healthy')
  const rule = (selector: string, enabled: boolean) =>
    `[[skills.config]]\n${selector}\nenabled = ${enabled}\n`
  const path = (directory: string) =>
    `path = ${JSON.stringify(join(directory, 'SKILL.md'))}`
  await mkdir(join(home, '.codex'))
  await writeFile(
    join(home, '.codex/config.toml'),
    [
      rule('name = "named"', false),
      rule(path(projectNamed), true),
      rule(path(order), false),
      rule(path(order), true),
      rule('name = "alias"', false),
      rule('name = "NAMED"', false),
      rule(`name = "healthy"\n${path(healthy)}`, false),
    ].join('\n'),
  )
  const report = parseAuditReport(await scan({ projectPath: project }))
  const codex = (scope: string, folder: string) => {
    const entry = report.entries.find(
      (item) =>
        item.directoryName === folder &&
        report.roots.find((root) => root.id === item.rootId)?.scope === scope,
    )
    const visibility = entry?.visibility[1]
    return visibility && `${visibility.state}: ${visibility.reason}`
  }
  assert.deepEqual(
    [
      codex('user', 'named'),
      codex('project', 'named'),
      codex('project', 'order'),
      codex('project', 'alias-folder'),
      codex('project', 'healthy'),
    ],
    [
      'disabled: enabled = false for name “named” in ~/.codex/config.toml',
      'expected: Repository skills',
      'expected: Repository skills',
      'disabled: enabled = false for name “alias” in ~/.codex/config.toml',
      'expected: Repository skills',
    ],
  )
  assert.deepEqual(report.settings[0], {
    harness: 'codex',
    path: join(await realpath(home), '.codex/config.toml'),
    status: 'read',
    message:
      '6 skill rules; Codex ignores 1 entry that doesn’t set exactly one of name or path',
  })
})

test('Codex skips skill files its parser rejects and keeps the ones it repairs', async (t) => {
  const { home, scan } = await fixture(t)
  const write = async (folder: string, text: string) => {
    await mkdir(join(home, '.agents/skills', folder), { recursive: true })
    await writeFile(join(home, '.agents/skills', folder, 'SKILL.md'), text)
  }
  const frontmatter = (fields: string) => `---\n${fields}\n---\nBody\n`
  await write('plain', 'No frontmatter.\n')
  await write('bom', `\uFEFF${frontmatter('name: bom\ndescription: x')}`)
  await write('blank', frontmatter('name: blank\ndescription: "   "'))
  await write('long', frontmatter(`name: ${'n'.repeat(65)}\ndescription: x`))
  await write(
    'twice',
    frontmatter('name: twice\ndescription: a\ndescription: b'),
  )
  await write('typed', frontmatter('name: typed\ndescription: x\nmetadata: x'))
  await write('unnamed', frontmatter('description: The folder name is used'))
  await write('colon', frontmatter('name: colon\ndescription: For AWS: ECS'))
  await write('number', frontmatter('name: number\ndescription: 42'))
  const report = parseAuditReport(await scan())
  const states = Object.fromEntries(
    report.entries.map((entry) => [
      entry.directoryName,
      `${entry.visibility[1].state}: ${entry.visibility[1].reason}`,
    ]),
  )
  assert.deepEqual(states, {
    blank: 'disabled: Codex skips it: no description',
    bom: 'disabled: Codex skips it: no frontmatter block between --- lines',
    colon: 'expected: User skills',
    long: 'disabled: Codex skips it: name is longer than 64 characters',
    number: 'expected: User skills',
    plain: 'disabled: Codex skips it: no frontmatter block between --- lines',
    twice: 'disabled: Codex skips it: frontmatter YAML doesn’t parse',
    typed: 'disabled: Codex skips it: frontmatter YAML doesn’t parse',
    unnamed: 'expected: User skills',
  })
  assert.ok(
    report.entries.every((entry) => entry.visibility[2].state === 'expected'),
  )
  assert.match(
    formatAuditReport(report, { home: await realpath(home) }),
    / {2}Codex +3 skills expected · 3 expected · 6 disabled locations\n/,
  )
})

test('a Codex config the client cannot load is reported and the scan continues', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'kept')
  await mkdir(join(home, '.codex'))
  const codexSettings = async (config: string) => {
    await writeFile(join(home, '.codex/config.toml'), config)
    const report = parseAuditReport(await scan())
    const { status, message } = report.settings[0]
    return [status, message, report.entries[0]?.visibility[1].state]
  }
  assert.deepEqual(
    await codexSettings(
      '[[skills.config]]\npath = "\\U00110000"\nenabled = false\n',
    ),
    [
      'unreadable',
      'Codex can’t load this file: a [[skills.config]] value has an invalid escape sequence.',
      'disabled',
    ],
  )
  assert.deepEqual(await codexSettings('[[skills.config]]\nname = "kept"\n'), [
    'unreadable',
    'Codex can’t load this file: a [[skills.config]] entry needs enabled = true or false.',
    'disabled',
  ])
  assert.deepEqual(
    await codexSettings(
      '[skills]\nconfig = [{ name = "kept", enabled = false }]\n',
    ),
    [
      'partial',
      'Some skill settings use a form this audit doesn’t interpret.',
      'expected',
    ],
  )
  assert.deepEqual(
    await codexSettings('[skills]\nmax_context_tokens = 4000\n'),
    ['read', '0 skill rules', 'expected'],
  )
})

test('a project folder the scan cannot open makes the report incomplete', async (t) => {
  const { home, project, skill, scan } = await fixture(t)
  const locked = join(project, 'locked')
  await skill(join(locked, '.agents/skills'), 'unread')
  await fs.chmod(locked, 0o000)
  try {
    try {
      await (await fs.opendir(locked)).close()
      t.skip('this user can read folders without permission')
      return
    } catch {}
    const report = parseAuditReport(await scan({ projectPath: project }))
    assert.equal(report.entries.length, 0)
    assert.deepEqual(report.nestedSearch, {
      status: 'partial',
      message:
        'Couldn’t open 1 project folder, starting with locked. Skill folders inside it may be missing from this report.',
    })
    assert.equal(auditSummary(report).headline, 'Scan incomplete')
    assert.match(
      formatAuditReport(report, { home: await realpath(home) }),
      /Couldn’t open 1 project folder, starting with locked\./,
    )
  } finally {
    await fs.chmod(locked, 0o700)
  }
})

test('synced and nested category skills are interpreted without cleanup claims', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.claude/skills/synced'), 'pdf')
  await skill(
    join(home, '.claude/skills/synced/account-1_org-2'),
    'account-docs',
  )
  await skill(join(home, '.claude/skills/team'), 'review')
  await skill(join(home, '.claude/skills'), 'synced-folder-skill')
  const report = parseAuditReport(await scan())
  const entry = (name: string) =>
    report.entries.find((item) => item.name === name)
  assert.equal(entry('pdf')?.synced, true)
  assert.deepEqual(entry('pdf')?.visibility[0], {
    harness: 'claude',
    state: 'expected',
    reason: 'Synced from claude.ai',
    note: '',
  })
  assert.equal(entry('account-docs')?.synced, true)
  assert.deepEqual(entry('account-docs')?.visibility[0], {
    harness: 'claude',
    state: 'expected',
    reason: 'Synced from claude.ai',
    note: '',
  })
  assert.equal(entry('review')?.synced, false)
  assert.equal(entry('review')?.visibility[0].state, 'unknown')
  assert.equal(entry('review')?.visibility[2].state, 'expected')
  assert.equal(entry('synced-folder-skill')?.visibility[0].state, 'expected')
  const prompt = findingPrompt(report, {
    kind: 'matching',
    name: 'pdf',
    entryIds: [entry('pdf')?.id ?? '', entry('review')?.id ?? ''],
  })
  assert.match(prompt, /Synced from claude\.ai: Claude Code manages this copy/)
  assert.match(prompt, /should be changed on claude\.ai, not edited locally/)
})

test('Claude precedence orders enterprise, personal and project copies while Codex copies coexist', async (t) => {
  const { base, home, project, skill, scan } = await fixture(t)
  const managed = join(base, 'managed/.claude/skills')
  await skill(managed, 'deploy', 'Enterprise')
  await skill(join(home, '.claude/skills'), 'deploy', 'Personal')
  await skill(join(project, '.claude/skills'), 'deploy', 'Project')
  await skill(join(home, '.agents/skills'), 'review')
  await skill(join(project, '.agents/skills'), 'review', 'Project review')
  const report = parseAuditReport(
    await scan(
      { projectPath: project },
      {
        systemRoots: [
          { path: managed, location: 'claude', label: 'Claude Code managed' },
        ],
      },
    ),
  )
  const precedence = report.findings.find(
    (finding) => finding.kind === 'claude-precedence',
  )
  assert.deepEqual(
    precedence?.entryIds.map(
      (id) =>
        report.roots.find(
          (root) =>
            root.id === report.entries.find((entry) => entry.id === id)?.rootId,
        )?.scope,
    ),
    ['system', 'user', 'project'],
  )
  const review = report.findings.find((finding) => finding.name === 'review')
  assert.ok(review)
  assert.deepEqual(
    nameResolution(review, report.entries).map((item) => item.harness),
    ['codex', 'grok-build'],
  )
  assert.match(
    nameResolution(review, report.entries)[0].note,
    /doesn’t merge skills sharing a name/,
  )
})

test('portability checks report independent metadata problems without rejecting the skill', async (t) => {
  const { home, scan } = await fixture(t)
  const directory = join(home, '.agents/skills/My Skill')
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'SKILL.md'),
    `---\nname: My Skill\ndescription: ${'d'.repeat(1100)}\n---\nBody\n`,
  )
  const other = join(home, '.cursor/skills/typed')
  await mkdir(other, { recursive: true })
  await writeFile(
    join(other, 'SKILL.md'),
    '---\nname: typed\ndescription: Typed fields\ncompatibility: 5\nmetadata:\n  version: 1\nallowed-tools:\n  - Read\n  - Bash\ndisable-model-invocation: yes\npaths: 3\n---\nBody\n',
  )
  const report = parseAuditReport(await scan())
  const messages = (name: string) =>
    report.issues
      .filter(
        (issue) =>
          report.entries.find((entry) => entry.id === issue.entryId)?.name ===
          name,
      )
      .map((issue) => `${issue.kind}: ${issue.message}`)
  assert.equal(report.entries.length, 2)
  assert.deepEqual(messages('My Skill'), [
    'portability: Name uses characters other than lowercase letters, numbers and single inner hyphens. The Agent Skills format and Grok Build require that form.',
    'portability: Description is 1,100 characters; the Agent Skills format allows 1,024.',
  ])
  const typed = messages('typed')
  assert.equal(typed.length, 4)
  assert.ok(typed.some((message) => message.includes('compatibility')))
  assert.ok(typed.some((message) => message.includes('metadata values')))
  assert.ok(typed.some((message) => message.includes('“yes”')))
  assert.ok(typed.some((message) => message.startsWith('portability: paths')))
  assert.ok(!typed.some((message) => message.includes('allowed-tools')))
  const entry = report.entries.find((item) => item.name === 'typed')
  assert.match(entry?.visibility[2].note ?? '', /Manual only/)
  assert.ok(report.roots.every((root) => root.status !== 'partial'))
})

test('missing explicit resources are reported without guessing from prose, code or variables', async (t) => {
  const { home, scan } = await fixture(t)
  const directory = join(home, '.agents/skills/linked')
  await mkdir(join(directory, 'references'), { recursive: true })
  await mkdir(join(directory, 'agents'))
  await writeFile(join(directory, 'references/ok.md'), 'ok')
  await writeFile(
    join(directory, 'SKILL.md'),
    [
      '---',
      'name: linked',
      'description: Links',
      '---',
      'Read [the guide](references/guide.md) and [ok](references/ok.md#top).',
      '![logo](assets/logo.png) [site](https://example.com) [anchor](#usage)',
      'Run `[code](scripts/run.sh)` or scripts/missing.sh from prose.',
      '[variable]({{root}}/x.md) [outside](../shared.md) [absolute](/etc/hosts)',
      '```',
      '[fenced](references/fenced.md)',
      '```',
      '[def]: references/defined.md',
    ].join('\n'),
  )
  await writeFile(
    join(directory, 'agents/openai.yaml'),
    'interface:\n  icon_small: assets/icon.svg\n  icon_large: assets/icon.svg\npolicy:\n  allow_implicit_invocation: false\n',
  )
  const report = parseAuditReport(await scan())
  assert.deepEqual(
    report.issues.map((issue) => [issue.kind, issue.message]),
    [
      [
        'missing-resource',
        'Linked file “references/guide.md” was not found in this skill folder.',
      ],
      [
        'missing-resource',
        'Linked file “assets/logo.png” was not found in this skill folder.',
      ],
      [
        'missing-resource',
        'Linked file “references/defined.md” was not found in this skill folder.',
      ],
      [
        'missing-resource',
        'Icon “assets/icon.svg” named in agents/openai.yaml was not found.',
      ],
    ],
  )
  assert.equal(
    report.entries[0].visibility[1].note,
    'Explicit use only (agents/openai.yaml)',
  )
})

test('a time limit during the nested-folder search returns a partial report', async (t) => {
  const { project, skill, scan } = await fixture(t)
  await skill(join(project, 'apps/web/.cursor/skills'), 'web')
  const deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  const opendir = fs.opendir
  const opening = t.mock.method(
    fs,
    'opendir',
    async (...args: Parameters<typeof fs.opendir>) => {
      deadline.abort(new DOMException('Timed out', 'TimeoutError'))
      return opendir(...args)
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    opening.mock.restore()
    syncBuiltinESMExports()
  })
  const report = parseAuditReport(await scan({ projectPath: project }))
  assert.equal(report.nestedSearch.status, 'partial')
  assert.match(report.nestedSearch.message, /time limit/)
  assert.ok(report.roots.every((root) => root.status !== 'scanned'))
  assert.ok(report.issues.some((issue) => issue.message.includes('20-second')))
})

test('link extraction stays linear on hostile lines and ignores encoded traversal', () => {
  const started = performance.now()
  assert.deepEqual(linkedPaths('['.repeat(262_144)), [])
  assert.deepEqual(linkedPaths(`[x${'](a'.repeat(87_000)}`), [])
  assert.deepEqual(linkedPaths(`[x${'](a "'.repeat(50_000)}`), [])
  assert.deepEqual(linkedPaths('`'.repeat(131_072)), [])
  assert.ok(performance.now() - started < 2000)
  assert.deepEqual(
    linkedPaths(
      '[a](..%5C..%5Cx) [b](%2E%2E/x) [c](references/a%20b.md "Title") [d](<assets/e f.png>)',
    ),
    ['references/a b.md', 'assets/e f.png'],
  )
  assert.deepEqual(
    linkedPaths(
      "Add it to [Team roster](its link). See [guide](docs/a.md 'Guide') and [faq](docs/b.md (FAQ) ) or [bad](docs/c.md \"open",
    ),
    ['docs/a.md', 'docs/b.md'],
  )
  assert.deepEqual(linkedPaths('[a](docs/q.md "it\\"s")'), ['docs/q.md'])
})

test('a time limit while reading a definition keeps its location incomplete', async (t) => {
  const { home, skill, scan } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'only')
  const deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  const openFile = fs.open
  const opening = t.mock.method(
    fs,
    'open',
    async (...args: Parameters<typeof fs.open>) => {
      deadline.abort(new DOMException('Timed out', 'TimeoutError'))
      return openFile(...args)
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    opening.mock.restore()
    syncBuiltinESMExports()
  })
  const report = parseAuditReport(await scan())
  assert.equal(report.entries.length, 0)
  const agents = report.roots.find((root) => root.location === 'agents')
  assert.equal(agents?.status, 'partial')
  assert.ok(
    report.issues.some(
      (issue) =>
        issue.rootId === agents?.id && issue.message.includes('20-second'),
    ),
  )
})

test('skill checks stay within the report limits the page accepts', async (t) => {
  const { home, scan } = await fixture(t)
  const links = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `[x](references/${index}.md)`,
    ).join(' ')
  for (let index = 0; index < 401; index++) {
    const directory = join(home, '.agents/skills', `skill-${index}`)
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, 'SKILL.md'),
      `---\nname: skill-${index}\ndescription: Links\n---\n${links(index ? 10 : 15)}\n`,
    )
  }
  const report = parseAuditReport(await scan())
  const first = report.entries.find((entry) => entry.name === 'skill-0')
  const firstChecks = report.issues.filter(
    (issue) => issue.entryId === first?.id,
  )
  assert.equal(firstChecks.length, 11)
  assert.equal(
    firstChecks[10].message,
    '5 more linked files were not found in this skill folder.',
  )
  assert.equal(
    report.issues.filter((issue) => issue.kind === 'missing-resource').length,
    4000,
  )
  assert.ok(
    report.issues.some(
      (issue) =>
        issue.kind === 'limit' &&
        /more skill checks.*not listed/.test(issue.message),
    ),
  )
  assert.ok(report.roots.every((root) => root.status !== 'partial'))
})
