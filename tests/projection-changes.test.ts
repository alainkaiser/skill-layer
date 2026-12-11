import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'

const mergeSha = 'b'.repeat(40)
const snapshotSha = 'c'.repeat(40)
const commentsRoute = 'repos/example/repo/issues/23/comments'
const images = ['skill-discovery.dark.png', 'skill-discovery.light.png']

function fixture(
  t: TestContext,
  { failed = false, changed = false, existing = false } = {},
) {
  const directory = mkdtempSync(join(tmpdir(), 'test-projection-changes-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const output = join(directory, 'artifact')
  const commentLog = join(directory, 'comments')
  const imageLog = join(directory, 'images')
  mkdirSync(output)
  for (const command of ['projections', 'git', 'gh'])
    writeFileSync(
      join(directory, command),
      `#!/bin/sh\nexec "$NODE" "$STUB" ${command} "$@"\n`,
      { mode: 0o755 },
    )

  return {
    run: (action: 'render' | 'publish') =>
      spawnSync(
        process.execPath,
        [`.github/scripts/${action}-projection-changes.mjs`, output],
        {
          encoding: 'utf8',
          env: {
            PATH: directory,
            TMPDIR: directory,
            NODE: process.execPath,
            STUB: join(process.cwd(), 'tests/fixtures/projection-command.mjs'),
            REPO: process.cwd(),
            EXISTING: existing ? '99' : '',
            FAILED: failed ? 'http-surface' : '',
            CHANGED: changed ? 'skill-discovery' : '',
            GITHUB_REPOSITORY: 'example/repo',
            PR_NUMBER: '23',
            MERGE_SHA: mergeSha,
          },
        },
      ),
    comments: (): { method: string; route: string; body: string }[] =>
      existsSync(commentLog)
        ? readFileSync(commentLog, 'utf8')
            .trimEnd()
            .split('\n')
            .map((line) => JSON.parse(line))
        : [],
    uploadedImages: (): string[] =>
      existsSync(imageLog) ? JSON.parse(readFileSync(imageLog, 'utf8')) : [],
  }
}

for (const scenario of [
  { name: 'posts an incomplete comparison without images', failed: true },
  {
    name: 'updates an incomplete comparison without images',
    failed: true,
    existing: true,
  },
  {
    name: 'posts incomplete results with the images that did render',
    failed: true,
    changed: true,
  },
  { name: 'posts a successful comparison with changes', changed: true },
  {
    name: 'leaves a successful first comparison without changes silent',
    silent: true,
  },
  {
    name: 'updates an existing comment when no projections changed',
    existing: true,
  },
]) {
  test(scenario.name, (t) => {
    const { run, comments, uploadedImages } = fixture(t, scenario)
    const render = run('render')
    assert.equal(render.status, scenario.failed ? 1 : 0, render.stderr)
    const publish = run('publish')
    assert.equal(publish.status, 0, publish.stderr)
    const posted = comments()
    assert.equal(posted.length, scenario.silent ? 0 : 1, publish.stdout)
    assert.deepEqual(uploadedImages(), scenario.changed ? images : [])
    if (scenario.silent) return
    const [{ method, route, body }] = posted
    assert.equal(method, scenario.existing ? 'PATCH' : 'POST')
    assert.equal(
      route,
      scenario.existing
        ? 'repos/example/repo/issues/comments/99'
        : commentsRoute,
    )
    assert.match(body, /^<!-- projection-changes -->/)
    if (scenario.failed) {
      assert.match(body, /Compared 3 of 4 projections/)
      assert.match(body, /Not compared: HTTP surface\./)
    } else assert.doesNotMatch(body, /Not compared/)
    if (scenario.changed) {
      assert.match(body, /Skill discovery: 1 added/)
      for (const image of images)
        assert.ok(
          body.includes(
            `https://github.com/example/repo/raw/${snapshotSha}/pull/23/${mergeSha}/${image}`,
          ),
        )
    } else assert.doesNotMatch(body, /<picture>/)
  })
}

test('fails publication when the render summary is missing', (t) => {
  const { run, comments } = fixture(t)
  const publish = run('publish')
  assert.equal(publish.status, 1, publish.stdout)
  assert.deepEqual(comments(), [])
})
