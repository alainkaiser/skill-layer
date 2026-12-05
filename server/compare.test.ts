import assert from 'node:assert/strict'
import {
  access,
  chmod,
  link,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { parseCompareResult } from '../shared/audit.js'
import { findingPrompt } from '../shared/fix-prompt.js'
import { auditSkills } from './audit.js'
import { compareCopies } from './compare.js'

const definition = '---\nname: tool\ndescription: Example\n---\nSame body\n'

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'skill-layer-compare-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const home = join(base, 'home')
  async function folder(root: string, files: Record<string, string>) {
    const directory = join(home, root, 'tool')
    for (const [path, contents] of Object.entries(files)) {
      await mkdir(join(directory, path, '..'), { recursive: true })
      await writeFile(join(directory, path), contents)
    }
    return directory
  }
  async function compare(kind?: string) {
    const report = await auditSkills({}, { home, systemRoots: [] })
    const finding = report.findings.find(
      (item) => item.name === 'tool' && (!kind || item.kind === kind),
    )
    assert.ok(finding, 'expected a finding for tool')
    const entries = finding.entryIds.map((id) => {
      const entry = report.entries.find((item) => item.id === id)
      assert.ok(entry)
      return entry
    })
    return {
      report,
      finding,
      result: parseCompareResult(
        await compareCopies(finding.name, report.id, entries),
      ),
    }
  }
  await mkdir(home)
  return { base, home, folder, compare }
}

test('identical definitions with different support files keep definition and package equality distinct', async (t) => {
  const { folder, compare } = await fixture(t)
  await folder('.agents/skills', {
    'SKILL.md': definition,
    'scripts/support.js': 'console.log(1)\n',
    'references/guide.md': 'Guide\n',
  })
  await folder('.claude/skills', {
    'SKILL.md': definition,
    'scripts/support.js': 'console.log(2)\nconsole.log(3)\n',
    'references/guide.md': 'Guide\n',
    'assets/extra.png': '\0binary',
  })
  const { report, finding, result } = await compare()
  assert.equal(finding.kind, 'matching')
  assert.deepEqual(
    result.differences.map((file) => [
      file.path,
      file.area,
      file.states.map((state) => state?.variant ?? null),
    ]),
    [
      ['scripts/support.js', 'scripts', ['1', '2']],
      ['assets/extra.png', 'assets', [null, '1']],
    ],
  )
  assert.equal(result.identicalFiles, 2)
  assert.equal(result.definitionBody, 'same')
  assert.deepEqual(result.definitionFields, [])
  assert.deepEqual(
    result.copies.map((copy) => [copy.label, copy.status, copy.packageGroup]),
    [
      ['A', 'complete', '1'],
      ['B', 'complete', '2'],
    ],
  )
  const support = result.differences[0].states
  assert.deepEqual(
    support.map((state) => state?.lines),
    [1, 2],
  )
  assert.equal(result.differences[1].states[1]?.lines, null)
  assert.equal(support[0]?.digest.length, 12)
  assert.ok(!JSON.stringify(result).includes('console.log'))
  const prompt = findingPrompt(report, finding, result)
  assert.match(prompt, /"scripts\/support\.js": A variant 1/)
  assert.doesNotMatch(prompt, /definition equality only/)
  assert.match(prompt, /The complete folders were compared above/)
  assert.ok(!prompt.includes('Same body'))
})

test('a shared SKILL.md inode does not make separate folders equal; a shared folder does', async (t) => {
  const { home, folder, compare } = await fixture(t)
  const source = await folder('.agents/skills', {
    'SKILL.md': definition,
    'references/a.md': 'A\n',
  })
  const hardlinked = join(home, '.cursor/skills/tool')
  await mkdir(hardlinked, { recursive: true })
  await link(join(source, 'SKILL.md'), join(hardlinked, 'SKILL.md'))
  await mkdir(join(home, '.claude/skills'), { recursive: true })
  await symlink(source, join(home, '.claude/skills/tool'), 'dir')
  const { finding, result } = await compare('shared')
  assert.equal(finding.entryIds.length, 3)
  const [agents, claude, cursor] = result.copies
  assert.equal(claude.sameFolderAs, agents.label)
  assert.equal(claude.packageGroup, agents.packageGroup)
  assert.notEqual(cursor.packageGroup, agents.packageGroup)
  assert.deepEqual(
    result.differences.map((file) => [
      file.path,
      file.states.map((state) => (state ? state.variant : null)),
    ]),
    [['references/a.md', ['1', '1', null]]],
  )
})

test('links inside folders are compared by reached content or link text, and scripts are never run', async (t) => {
  const { base, folder, compare } = await fixture(t)
  const marker = join(base, 'executed')
  const script = `#!/bin/sh\ntouch ${JSON.stringify(marker)}\n`
  const outside = join(base, 'outside.sh')
  await writeFile(outside, script)
  const first = await folder('.agents/skills', {
    'SKILL.md': definition,
    'scripts/run.sh': script,
  })
  await chmod(join(first, 'scripts/run.sh'), 0o755)
  const second = await folder('.claude/skills', { 'SKILL.md': definition })
  await mkdir(join(second, 'scripts'))
  await symlink(outside, join(second, 'scripts/run.sh'))
  await symlink(join(base, 'missing'), join(second, 'broken'))
  await symlink(base, join(second, 'folder-link'), 'dir')
  const { result } = await compare()
  assert.deepEqual(
    result.differences.map((file) => [
      file.path,
      file.states.map((state) => state && `${state.type}:${state.variant}`),
    ]),
    [
      ['broken', [null, 'link:1']],
      ['folder-link', [null, 'link:1']],
    ],
  )
  assert.equal(result.identicalFiles, 2)
  await assert.rejects(access(marker))
})

test('oversized files and cancellation leave comparisons explicitly incomplete', async (t) => {
  const { folder, compare } = await fixture(t)
  await folder('.agents/skills', {
    'SKILL.md': definition,
    'assets/large.bin': 'x'.repeat(8_388_609),
  })
  await folder('.claude/skills', {
    'SKILL.md': '---\nname: tool\n---\nOther\n',
  })
  const { result, report } = await compare()
  assert.equal(result.copies[0].status, 'partial')
  assert.equal(result.copies[0].packageGroup, '')
  assert.match(result.copies[0].notes.join(' '), /larger than 8 MiB/i)
  assert.deepEqual(result.definitionFields, ['description'])
  assert.equal(result.definitionBody, 'different')
  assert.equal(
    result.differences.find((file) => file.path === 'assets/large.bin')
      ?.states[0]?.type,
    'unread',
  )
  const entries = report.entries
  await assert.rejects(
    compareCopies('tool', report.id, entries, {
      signal: AbortSignal.abort(),
    }),
    { name: 'AbortError' },
  )
})

test('files an incomplete copy never reached are not reported as absent', async (t) => {
  const { folder, compare } = await fixture(t)
  const crowded = await folder('.agents/skills', { 'SKILL.md': definition })
  for (let index = 0; index < 4001; index++)
    await writeFile(join(crowded, `file-${index}`), '')
  await mkdir(join(crowded, 'scripts'))
  await writeFile(join(crowded, 'scripts/run.sh'), 'same\n')
  await folder('.claude/skills', {
    'SKILL.md': definition,
    'scripts/run.sh': 'same\n',
  })
  const { result } = await compare()
  assert.equal(result.copies[0].status, 'partial')
  assert.match(result.copies[0].notes.join(' '), /entry-count limit/)
  const run = result.differences.find((file) => file.path === 'scripts/run.sh')
  assert.equal(run?.states[0]?.type, 'unread')
  assert.match(run?.states[0]?.reason ?? '', /Not reached/)
})

test('many differing frontmatter fields stay within the comparison limits', async (t) => {
  const { folder, compare } = await fixture(t)
  const fields = (value: string) =>
    Array.from({ length: 40 }, (_, index) => `field-${index}: ${value}`).join(
      '\n',
    )
  await folder('.agents/skills', {
    'SKILL.md': `---\nname: tool\ndescription: Example\n${fields('a')}\n---\nBody\n`,
  })
  await folder('.claude/skills', {
    'SKILL.md': `---\nname: tool\ndescription: Example\n${fields('b')}\n---\nBody\n`,
  })
  const { result } = await compare()
  assert.equal(result.definitionFields.length, 33)
  assert.equal(result.definitionFields.at(-1), '8 more')
})

test('a folder replaced after the audit is not compared in its place', async (t) => {
  const { base, folder, home } = await fixture(t)
  await folder('.agents/skills', { 'SKILL.md': definition })
  const replaced = await folder('.claude/skills', { 'SKILL.md': definition })
  const report = await auditSkills({}, { home, systemRoots: [] })
  const finding = report.findings.find((item) => item.kind === 'matching')
  assert.ok(finding)
  await rm(replaced, { recursive: true })
  await mkdir(join(base, 'unrelated'))
  await writeFile(join(base, 'unrelated/SKILL.md'), definition)
  await symlink(join(base, 'unrelated'), replaced, 'dir')
  const entries = report.entries.filter((entry) =>
    finding.entryIds.includes(entry.id),
  )
  const result = await compareCopies('tool', report.id, entries)
  assert.equal(result.copies[1].status, 'unreadable')
  assert.match(result.copies[1].notes[0], /changed since the audit/)
})
