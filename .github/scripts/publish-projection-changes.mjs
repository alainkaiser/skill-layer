import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [input] = process.argv.slice(2)
if (!input)
  throw new Error('Usage: publish-projection-changes.mjs <rendered directory>')

const { GH_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, MERGE_SHA } = process.env
const marker = '<!-- projection-changes -->'
const branch = 'projections-snapshots'
const folder = `pull/${PR_NUMBER}/${MERGE_SHA}`

const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()

const { status, body } = JSON.parse(
  readFileSync(join(input, 'comment.json'), 'utf8'),
)
if (
  !['changed', 'unchanged', 'incomplete'].includes(status) ||
  typeof body !== 'string'
)
  throw new Error('Invalid projection comparison summary')

const existing = run('gh', [
  'api',
  `repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/comments`,
  '--paginate',
  '--jq',
  `.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("${marker}"))) | .id`,
]).split('\n')[0]
if (status === 'unchanged' && !existing) {
  console.log('No projection changed, and there is no comment to update.')
  process.exit(0)
}

const images = readdirSync(input).filter((name) => name.endsWith('.png'))
const commitImages = () => {
  const checkout = mkdtempSync(join(tmpdir(), 'projection-changes-'))
  const git = (...args) => run('git', args, checkout)
  git('init', '--quiet')
  git(
    'config',
    'http.https://github.com/.extraheader',
    `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${GH_TOKEN}`).toString('base64')}`,
  )
  git('remote', 'add', 'origin', `https://github.com/${GITHUB_REPOSITORY}`)
  const remote = git('ls-remote', '--heads', 'origin', branch)
  if (remote) {
    git('fetch', '--quiet', '--depth=1', 'origin', branch)
    git('checkout', '--quiet', '-B', branch, 'FETCH_HEAD')
  } else git('checkout', '--quiet', '--orphan', branch)

  mkdirSync(join(checkout, folder), { recursive: true })
  for (const image of images)
    cpSync(join(input, image), join(checkout, folder, image))
  git('add', folder)
  if (!git('status', '--porcelain')) return git('rev-parse', 'HEAD')
  git(
    '-c',
    'user.name=github-actions[bot]',
    '-c',
    'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit',
    '--quiet',
    '--message',
    `Projection changes for #${PR_NUMBER} at ${MERGE_SHA.slice(0, 7)}`,
  )
  git('push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`)
  return git('rev-parse', 'HEAD')
}

let comment = body
if (images.length > 0) {
  let commit
  for (let attempt = 1; !commit; attempt++) {
    try {
      commit = commitImages()
    } catch (error) {
      if (attempt === 5) throw error
      console.log(`Push to ${branch} was rejected; retrying from its new tip.`)
    }
  }
  comment = body.replaceAll(
    '{{images}}',
    `https://github.com/${GITHUB_REPOSITORY}/raw/${commit}/${folder}`,
  )
}

const file = join(input, 'comment.final.md')
writeFileSync(file, comment)
if (existing)
  run('gh', [
    'api',
    '--method',
    'PATCH',
    `repos/${GITHUB_REPOSITORY}/issues/comments/${existing}`,
    '-F',
    `body=@${file}`,
  ])
else
  run('gh', [
    'api',
    `repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/comments`,
    '-F',
    `body=@${file}`,
  ])
