import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [output] = process.argv.slice(2)
if (!output)
  throw new Error('Usage: render-projection-changes.mjs <output directory>')

const cli = process.env.PROJECTIONS_CLI ?? 'projections'
const run = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
const short = (revision) => revision.slice(0, 7)

const base = run('git', ['rev-parse', 'HEAD^1'])
const head = run('git', ['rev-parse', 'HEAD'])
const { projections } = JSON.parse(run(cli, ['list', '--json']))

mkdirSync(output, { recursive: true })
const changed = []
const unchanged = []
const failed = []

for (const { definition } of projections) {
  const { id, title } = definition
  const document = join(output, `${id}.json`)
  try {
    run(cli, [
      'compare',
      '--projection',
      id,
      '--trust',
      '--definition',
      'head',
      `${base}..${head}`,
      '--output',
      document,
    ])
  } catch {
    failed.push(title)
    continue
  }

  const { changes } = JSON.parse(readFileSync(document, 'utf8')).comparison
  if (changes.length === 0) {
    unchanged.push(title)
    continue
  }

  for (const theme of ['light', 'dark'])
    run(cli, [
      'show',
      '--from',
      document,
      '--png',
      join(output, `${id}.${theme}.png`),
      '--theme',
      theme,
      '--scale',
      '2',
    ])
  const counts = Object.entries(
    Object.groupBy(changes, (change) => change.status),
  ).map(([status, items]) => `${items.length} ${status}`)
  changed.push({ id, title, counts })
}

const status =
  failed.length > 0
    ? 'incomplete'
    : changed.length > 0
      ? 'changed'
      : 'unchanged'
const lines = [
  '<!-- projection-changes -->',
  '### Projections',
  '',
  status === 'incomplete'
    ? `Comparison incomplete. Compared ${changed.length + unchanged.length} of ${projections.length} projections with \`${short(base)}\`.`
    : `This pull request changes ${changed.length} of ${projections.length} projections, compared with \`${short(base)}\`.`,
  '',
]
if (failed.length > 0) lines.push(`Not compared: ${failed.join(', ')}.`, '')
for (const { id, title, counts } of changed)
  lines.push(
    `#### ${title}: ${counts.join(', ')}`,
    '',
    '<picture>',
    `  <source media="(prefers-color-scheme: dark)" srcset="{{images}}/${id}.dark.png">`,
    `  <img alt="${title} changes" src="{{images}}/${id}.light.png">`,
    '</picture>',
    '',
  )
if (unchanged.length > 0) lines.push(`Unchanged: ${unchanged.join(', ')}.`, '')
lines.push(
  `<sub>Explore it in the viewer: \`git fetch origin ${head} && projections compare --all --trust --definition head ${short(base)}..${short(head)}\`</sub>`,
)
writeFileSync(
  join(output, 'comment.json'),
  JSON.stringify({ status, body: `${lines.join('\n')}\n` }),
)

if (failed.length > 0) throw new Error(`Could not compare ${failed.join(', ')}`)
