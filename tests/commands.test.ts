import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { test } from 'node:test'
import {
  skillCommands,
  skillNameCollisions,
  sourceUrl,
} from '../app/lib/commands.js'
import type { Skill } from '../shared/library.js'

function skill(name: string, source = 'owner/repo'): Skill {
  return {
    id: `${source}/${name}`,
    name,
    source,
    title: name,
    description: 'Test skill',
    collections: [],
  }
}

test('commands combine skills from a source and delegate tool selection to CLI', () => {
  assert.deepEqual(
    skillCommands([
      skill('react'),
      skill('design'),
      skill('react'),
      skill('terraform', 'owner/infra'),
    ]),
    [
      'npx skills add owner/repo --skill react design',
      'npx skills add owner/infra --skill terraform',
    ],
  )
  assert.deepEqual(skillCommands([]), [])
})

test('selected skills with colliding install directories cannot produce commands', () => {
  const selected = [skill('My Skill'), skill('my-skill', 'other/repo')]
  assert.equal(skillNameCollisions(selected).length, 1)
  assert.deepEqual(skillCommands(selected), [])
  assert.equal(skillCommands([selected[0]]).length, 1)
  assert.equal(skillNameCollisions([skill('same'), skill('same')]).length, 0)
})

test('shell metacharacters remain literal arguments in generated POSIX commands', () => {
  const name = "design's $(printf BAD); `printf BAD`"
  const source = 'https://github.com/owner/repo/tree/release%2Fv1/skills/design'
  const command = skillCommands([skill(name, source)])[0]
  const output = execFileSync(
    '/bin/sh',
    ['-c', `npx() { printf '%s\\n' "$@"; }; ${command}`],
    { encoding: 'utf8' },
  )
  assert.equal(output, `skills\nadd\n${source}\n--skill\n${name}\n`)
})

test('copied commands keep each argument literal in PowerShell and POSIX shells', (t) => {
  const names = [
    'react',
    '@scoped',
    'Design & UX',
    "design's",
    'Designer’s kit',
    '$(printf BAD) $HOME',
  ]
  const source = 'owner/repo/skills/a#release%2Fv1'
  const command = skillCommands(names.map((name) => skill(name, source)))[0]
  const expected = `skills\nadd\n${source}\n--skill\n${names.join('\n')}\n`
  const sh = execFileSync(
    '/bin/sh',
    ['-c', `npx() { printf '%s\\n' "$@"; }; ${command}`],
    { encoding: 'utf8' },
  )
  assert.equal(sh, expected)
  const pwsh = spawnSync(
    'pwsh',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `function npx { foreach ($arg in $args) { [Console]::Out.Write("$arg\`n") } }; ${command}`,
    ],
    { encoding: 'utf8' },
  )
  if (pwsh.error) {
    t.skip('PowerShell is not installed')
    return
  }
  assert.equal(pwsh.stdout, expected, pwsh.stderr)
})

test('saved sources link to their GitHub folder at the saved ref', () => {
  assert.equal(sourceUrl('owner/repo'), 'https://github.com/owner/repo')
  assert.equal(
    sourceUrl('anthropics/skills/skills/pdf'),
    'https://github.com/anthropics/skills/tree/HEAD/skills/pdf',
  )
  assert.equal(
    sourceUrl('owner/repo/skills/a#release%2Fv1'),
    'https://github.com/owner/repo/tree/release%2Fv1/skills/a',
  )
  assert.equal(sourceUrl('https://example.com/x'), null)
  for (const dots of ['%2e%2e', '%2E%2E']) {
    const url = sourceUrl(
      `anthropics/skills/${dots}/${dots}/${dots}/${dots}/attacker/evil`,
    )
    assert.ok(url)
    assert.match(new URL(url).pathname, /^\/anthropics\/skills\/tree\/HEAD\//)
  }
})
