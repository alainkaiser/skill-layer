import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import {
  installedSkillName,
  shellArgument,
  skillCommands,
  skillNameCollisions,
  skillsWithoutCommands,
  sourceUrl,
} from '../app/lib/commands.js'
import type { Skill } from '../shared/library.js'
import { parseSourceInput } from '../shared/source-input.js'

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
      'npx skills add "owner/repo" --skill "react" "design"',
      'npx skills add "owner/infra" --skill "terraform"',
    ],
  )
  assert.deepEqual(skillCommands([]), [])
})

test('commands carry a pinned ref decoded, as the skills CLI reads it', () => {
  for (const [ref, encoded] of [
    ['release/v1', 'release%2Fv1'],
    ['feat/\u0370x', 'feat%2F%CD%B0x'],
  ]) {
    const [command] = skillCommands([
      skill('react', `owner/repo/skills#${encoded}`),
    ])
    assert.equal(
      command,
      `npx skills add "owner/repo/skills#${ref}" --skill "react"`,
    )
    assert.equal(parseSourceInput(command).ref, ref)
  }
})

test('selected skills with colliding install directories cannot produce commands', () => {
  const selected = [skill('My Skill'), skill('my-skill', 'other/repo')]
  assert.equal(skillNameCollisions(selected).length, 1)
  assert.deepEqual(skillCommands(selected), [])
  assert.equal(skillCommands([selected[0]]).length, 1)
  assert.equal(skillNameCollisions([skill('same'), skill('same')]).length, 0)
})

const hostileValues = [
  'x’;calc;’$',
  'x&calc&x',
  "a';calc;'$",
  "design's $(printf BAD); `printf BAD`",
  '$(printf BAD) $HOME',
  'Design & UX',
  'Review | improve <code>',
  'a"b',
  'a“b”c',
  'a„b',
  'a`b',
  'a\\b',
  'x!y',
  'a%PATH%b',
  'a%2fb',
  'a%b',
  'a%41',
  '%CD%41',
  '%CD:~0,1%41',
  'feat%2F%CD%B0x',
  '/x',
  'a\u02BAb',
  'a\u02BCb',
  'a\u01C0b',
  'a\u01C3b',
  'a\u0300b',
  'a\u0302b',
  'x\u030E --global \u030Ey',
  'a\u2474b',
  'a\u3164b',
  'a\uFE0Fb',
  'a\u202Eb',
  'a^b',
  'a(b)',
  'a{b}',
  'a;b',
  'a*b',
  'a?b',
  'a[b]',
  'a\u00A0b',
  'a\u2013b',
  'a\u3000b',
  '-option',
]

const hostileRefs = [
  'owner/repo#x%26calc%26x',
  'owner/repo#%24(printf%20BAD)',
  'owner/repo#%25CD%25',
  'owner/repo#a%40b',
  'owner/repo#%E2%80%99%3Bcalc',
  'owner/repo#%CD%41',
]

test('names and sources a shell could run as code produce no command', () => {
  for (const source of hostileRefs)
    assert.deepEqual(skillCommands([skill('react', source)]), [], source)
  for (const value of hostileValues) {
    assert.equal(shellArgument(value), null, value)
    assert.deepEqual(skillCommands([skill(value)]), [], value)
    assert.deepEqual(skillCommands([skill('react', value)]), [], value)
    assert.deepEqual(
      skillsWithoutCommands([skill('react'), skill(value)]).map(
        ({ name }) => name,
      ),
      [value],
    )
    assert.deepEqual(
      skillCommands([skill('react'), skill(value, 'owner/other')]),
      [],
    )
  }
})

function corpus() {
  const alphabet = [
    ...Array.from({ length: 95 }, (_, index) =>
      String.fromCharCode(32 + index),
    ),
    ...'’‘“”„‚‛–—\u00A0\u3000é日\u0301\u02BA\u02BC\u2474\u3164\uFE0F\uFF21',
    ...['%2F', '%CD', '%41', '%25'],
  ]
  let seed = 20261208
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const values = [
    'react',
    '@scoped',
    "design's",
    'Designer’s kit',
    'Design UX',
    'Café',
    '日本語',
    'e\u0301tude',
    '007',
    '1kb',
    '0x10',
    '1e5',
    '#tag',
    '~home',
    'a=b',
    'a+b,c',
    'two  spaces',
    'release%2Fv1',
    'G',
    'L',
    'NUL',
    'スーパー',
    '\uFF21',
  ]
  for (let index = 0; index < 600; index++) {
    const length = 1 + Math.floor(random() * 10)
    values.push(
      Array.from(
        { length },
        () => alphabet[Math.floor(random() * alphabet.length)],
      ).join(''),
    )
  }
  return values.filter((value) => value.trim() === value)
}

const globalAliases =
  "alias -g G='| printf BAD' L='; printf BAD' NUL='> /dev/null'\n"

const shells: Array<[string, string[], boolean?]> = [
  ['sh', ['-c']],
  ['dash', ['-c']],
  ['bash', ['-c']],
  ['zsh', ['-f', '-c']],
  ['zsh', ['-f', '-o', 'extendedglob', '-c']],
  ['zsh', ['-c'], true],
  ['pwsh', ['-NoProfile', '-NonInteractive', '-Command']],
]

test('copied commands reach npx as the exact arguments in real shells', async (t) => {
  const accepted = corpus().filter((value) => shellArgument(value) !== null)
  const blocked = corpus().length - accepted.length
  assert.ok(accepted.length > 100 && blocked > 100)
  const expected: string[][] = []
  const commands: string[] = []
  const names = new Map<string, string>()
  for (const value of accepted) {
    const name = installedSkillName(value)
    if (!names.has(name)) names.set(name, value)
  }
  const together = skillCommands([...names.values()].map((name) => skill(name)))
  assert.equal(together.length, 1)
  commands.push(...together)
  expected.push(['skills', 'add', 'owner/repo', '--skill', ...names.values()])
  for (const value of accepted.filter((value) => !value.includes('#'))) {
    for (const [ref, decoded] of [
      ['release%2Fv1', 'release/v1'],
      ['feat%2F%CD%B0x', 'feat/\u0370x'],
    ]) {
      commands.push(
        ...skillCommands([skill(value, `owner/repo/${value}#${ref}`)]),
      )
      expected.push([
        'skills',
        'add',
        `owner/repo/${value}#${decoded}`,
        '--skill',
        value,
      ])
    }
  }
  const bin = await mkdtemp(join(tmpdir(), 'skill-layer-npx-'))
  t.after(() => rm(bin, { recursive: true, force: true }))
  await writeFile(
    join(bin, 'npx'),
    "#!/bin/sh\nprintf '%s\\000' \"$@\"\nprintf '\\n'\n",
    { mode: 0o755 },
  )
  await writeFile(join(bin, '.zshenv'), globalAliases)
  for (const [shell, args, zshenv] of shells) {
    const label = [
      shell,
      ...args.slice(0, -1),
      zshenv ? 'with global aliases' : '',
    ]
      .filter(Boolean)
      .join(' ')
    await t.test(label, (t) => {
      const result = spawnSync(shell, [...args, commands.join('\n')], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          ...(zshenv ? { ZDOTDIR: bin } : {}),
        },
        maxBuffer: 16 * 1024 * 1024,
      })
      if (result.error) {
        t.skip(`${shell} is not installed`)
        return
      }
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(
        result.stdout
          .split('\n')
          .slice(0, -1)
          .map((line) => line.split('\0').slice(0, -1)),
        expected,
      )
    })
  }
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
})
