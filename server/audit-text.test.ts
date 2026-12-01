import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { auditSkills } from './audit.js'
import { formatAuditReport } from './audit-text.js'

async function home(t: TestContext) {
  const base = await realpath(
    await mkdtemp(join(tmpdir(), 'skill-layer-text-')),
  )
  t.after(() => rm(base, { recursive: true, force: true }))
  async function skill(root: string, name: string, body: string) {
    await mkdir(join(base, root, name), { recursive: true })
    await writeFile(
      join(base, root, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Example skill\n---\n${body}\n`,
    )
  }
  return { base, skill }
}

test('terminal report names conflicting copies, their readers and tool behavior', async (t) => {
  const { base, skill } = await home(t)
  await skill('.agents/skills', 'deploy', 'One way')
  await skill('.claude/skills', 'deploy', 'Another way')
  await skill('.cursor/skills', 'review', 'Same')
  await skill('.agents/skills', 'review', 'Same')
  const report = await auditSkills({}, { home: base, systemRoots: [] })
  const text = formatAuditReport(report, { home: base })
  assert.match(text, /^Skill Layer audit · 1 skill name to review\n/)
  assert.match(text, /4 skill locations · user folders only/)
  assert.match(
    text,
    / {2}Grok Build +2 skills expected · 4 expected locations\n/,
  )
  assert.match(
    text,
    /Grok Build CLI +2 skills expected · 3 expected locations\n/,
  )
  assert.match(
    text,
    /Different definitions \(1\)\n {2}deploy\n {4}~\/\.agents\/skills\/deploy\/SKILL\.md\n {6}read by Codex, Grok Build, Grok Build CLI\n {4}~\/\.claude\/skills\/deploy\/SKILL\.md\n {6}read by Claude Code, Grok Build, Grok Build CLI\n {4}Grok Build: 2 copies may be found.*\n {4}Grok Build CLI: 2 copies may be found/,
  )
  assert.match(text, /Also found: 1 matching definition, 0 shared files/)
  assert.doesNotMatch(text, /One way|Another way/)
})

test('terminal report for a clean scan says so and applies styles only through the hook', async (t) => {
  const { base, skill } = await home(t)
  await skill('.agents/skills', 'solo', 'Only copy')
  const report = await auditSkills({}, { home: base, systemRoots: [] })
  assert.match(
    formatAuditReport(report, { home: base }),
    /^Skill Layer audit · No issues found in the scanned locations\n/,
  )
  const styled = formatAuditReport(report, {
    home: base,
    style: (format, text) => `<${format}>${text}</${format}>`,
  })
  assert.match(styled, /^<bold>Skill Layer audit<\/bold> · No issues found/)
})

test('terminal report escapes control characters from folder names', async (t) => {
  const { base, skill } = await home(t)
  await skill('.agents/skills', 'dir\u001b[31mred', 'Body')
  const report = await auditSkills({}, { home: base, systemRoots: [] })
  const text = formatAuditReport(report, { home: base })
  assert.ok(!text.includes('\u001b'), 'no raw escape byte')
  assert.match(text, /dir\\x1b\[31mred/)
})
