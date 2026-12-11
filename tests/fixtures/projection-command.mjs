import {
  appendFileSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

const [command, ...args] = process.argv.slice(2)
const value = (flag) => args[args.indexOf(flag) + 1]
const { TMPDIR, MERGE_SHA, PR_NUMBER, EXISTING, FAILED, CHANGED } = process.env

if (command === 'projections') {
  if (args[0] === 'list') {
    const projections = [
      ['http-surface', 'HTTP surface'],
      ['hosted-library', 'Hosted library access'],
      ['skill-discovery', 'Skill discovery'],
      ['workspace-dependencies', 'Workspace dependencies'],
    ].map(([id, title]) => ({ definition: { id, title } }))
    console.log(JSON.stringify({ projections }))
  } else if (args[0] === 'compare') {
    const id = value('--projection')
    if (id === FAILED) process.exit(1)
    const changes = id === CHANGED ? [{ status: 'added' }] : []
    writeFileSync(
      value('--output'),
      JSON.stringify({ comparison: { changes } }),
    )
  } else if (args[0] === 'show') writeFileSync(value('--png'), 'fixture image')
  else throw new Error(args.join(' '))
} else if (command === 'git') {
  if (args[0] === 'rev-parse') {
    if (args[1] === 'HEAD^1') console.log('a'.repeat(40))
    else
      console.log(
        process.cwd() === process.env.REPO ? MERGE_SHA : 'c'.repeat(40),
      )
  } else if (args[0] === 'status') console.log('A fixture image')
  else if (args[0] === 'push') {
    const images = readdirSync(join('pull', PR_NUMBER, MERGE_SHA)).sort()
    writeFileSync(join(TMPDIR, 'images'), JSON.stringify(images))
  }
} else if (command === 'gh') {
  if (args.includes('--paginate')) {
    if (EXISTING) console.log(EXISTING)
  } else {
    const body = readFileSync(value('-F').slice('body=@'.length), 'utf8')
    const method = args.includes('--method') ? value('--method') : 'POST'
    const route = args.find((arg) => arg.startsWith('repos/'))
    appendFileSync(
      join(TMPDIR, 'comments'),
      `${JSON.stringify({ method, route, body })}\n`,
    )
  }
} else throw new Error(command)
