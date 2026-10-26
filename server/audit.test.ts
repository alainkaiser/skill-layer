import assert from 'node:assert/strict'
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { parseAuditReport } from '../shared/audit.js'
import { auditSkills, parseAuditRequest } from './audit.js'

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
  return { base, home, project, skill }
}

test('shared links and hardlinks are not reported as independent copies', async (t) => {
  const { home, skill } = await fixture(t)
  const source = await skill(join(home, '.agents/skills'), 'design')
  await mkdir(join(home, '.claude/skills'), { recursive: true })
  await symlink(source, join(home, '.claude/skills/design'), 'dir')
  const hardlink = join(home, '.cursor/skills/design')
  await mkdir(hardlink, { recursive: true })
  await link(join(source, 'SKILL.md'), join(hardlink, 'SKILL.md'))
  const before = await readFile(join(source, 'SKILL.md'), 'utf8')
  const report = parseAuditReport(await auditSkills({}, { home }))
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
  const { home, skill } = await fixture(t)
  await skill(join(home, '.agents/skills'), 'design')
  await skill(join(home, '.cursor/skills'), 'design')
  await skill(join(home, '.agents/skills'), 'deploy')
  await skill(join(home, '.claude/skills'), 'deploy', 'Different guidance')
  const report = await auditSkills({}, { home })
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
  const { home, project, skill } = await fixture(t)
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
  const report = await auditSkills({ projectPath: project }, { home })
  const overrides = report.findings.filter(
    (finding) => finding.kind === 'claude-precedence',
  )
  assert.equal(overrides.length, 1)
  assert.equal(overrides[0].name, 'deploy')
  assert.equal(
    report.findings.find((finding) => finding.name === 'review')?.kind,
    'conflict',
  )
  assert.equal(report.roots.length, 8)
})

test('broken links, file symlinks, cycles, malformed metadata and missing roots are explicit', async (t) => {
  const { home, skill } = await fixture(t)
  const root = join(home, '.agents/skills')
  const bad = await skill(root, 'bad')
  await writeFile(
    join(bad, 'SKILL.md'),
    '---\nname: [broken\n---\nprivate body',
  )
  await symlink(join(home, 'absent'), join(root, 'broken'), 'dir')
  await symlink(root, join(root, 'cycle'), 'dir')
  await mkdir(join(root, 'linked-file'))
  await symlink(join(bad, 'SKILL.md'), join(root, 'linked-file/SKILL.md'))
  const report = await auditSkills({}, { home })
  assert.deepEqual(
    new Set(report.issues.map((issue) => issue.kind)),
    new Set(['broken-link', 'unsafe-file', 'cycle', 'metadata']),
  )
  assert.equal(
    report.roots.find((root) => root.location === 'agents')?.status,
    'partial',
  )
  assert.equal(
    report.roots.filter((root) => root.status === 'missing').length,
    3,
  )
  assert.ok(!JSON.stringify(report).includes('private body'))
})

test('scan stays in known roots and skips skill resources, hidden folders and nested projects', async (t) => {
  const { home, project, skill } = await fixture(t)
  const root = join(home, '.agents/skills')
  const parent = await skill(root, 'real')
  await skill(join(parent, 'resources'), 'not-a-separate-skill')
  await skill(join(root, '.hidden'), 'excluded')
  await skill(join(root, 'node_modules'), 'excluded')
  await skill(join(home, 'somewhere-else'), 'excluded')
  await skill(join(project, 'nested/.agents/skills'), 'excluded')
  await skill(join(root, 'category'), 'nested-skill')
  const report = await auditSkills({ projectPath: project }, { home })
  assert.deepEqual(report.entries.map((entry) => entry.name).sort(), [
    'nested-skill',
    'real',
  ])
})

test('oversized definitions and excessive nesting report incomplete coverage', async (t) => {
  const { home, skill } = await fixture(t)
  const huge = await skill(join(home, '.agents/skills'), 'huge')
  await writeFile(join(huge, 'SKILL.md'), 'x'.repeat(262_145))
  await skill(join(home, '.cursor/skills/a/b/c/d/e/f/g/h/i'), 'too-deep')
  const report = await auditSkills({}, { home })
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
  const { home } = await fixture(t)
  await mkdir(join(home, '.codex'))
  await writeFile(join(home, '.codex/skills'), 'Not a folder')
  const report = await auditSkills({}, { home })
  assert.equal(
    report.roots.find((root) => root.location === 'codex')?.status,
    'partial',
  )
  assert.equal(report.issues[0].kind, 'unsafe-file')
})
