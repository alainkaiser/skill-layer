import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  lstat,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { LibraryDocument } from '../shared/library.js'
import {
  MAX_LIBRARY_BYTES,
  parseLibrary,
  parseResolvedSource,
} from '../shared/library-schema.js'
import { HttpError } from './errors.js'
import { openLibraryStore } from './store.js'

const blank: LibraryDocument = {
  version: 1,
  revision: 0,
  skills: [],
  collections: [],
}
const populated: LibraryDocument = {
  ...blank,
  collections: [{ id: 'favorites', name: 'Favorites' }],
  skills: [
    {
      id: 'design',
      name: 'design',
      title: 'Design',
      description: 'Useful design guidance.',
      source: 'owner/repo',
      collections: ['favorites'],
    },
  ],
}

const temporaryDirectories: string[] = []
after(async () => {
  await Promise.all(
    temporaryDirectories.map((dir) =>
      rm(dir, { recursive: true, force: true }),
    ),
  )
})

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'skill-layer-store-'))
  temporaryDirectories.push(dir)
  return dir
}

test('an absent library is blank; an atomic save survives reopening', async (t) => {
  const dir = await fixture()
  const store = await openLibraryStore(dir)
  assert.deepEqual(await store.read(), blank)
  const saved = await store.update(populated)
  assert.deepEqual(saved, { ...populated, revision: 1 })
  assert.deepEqual(JSON.parse(await readFile(store.path, 'utf8')), saved)
  if (process.platform !== 'win32')
    assert.equal((await stat(store.path)).mode & 0o777, 0o600)
  await store.close()
  const reopened = await openLibraryStore(dir)
  t.after(() => reopened.close())
  assert.deepEqual(await reopened.read(), saved)
  assert.deepEqual((await readdir(dir)).sort(), [
    'library.json',
    'library.lock',
  ])
})

test('two writes at the same revision yield one save and one conflict', async (t) => {
  const store = await openLibraryStore(await fixture())
  t.after(() => store.close())
  const results = await Promise.allSettled([
    store.update(populated),
    store.update({
      ...populated,
      collections: [{ id: 'favorites', name: 'Changed' }],
    }),
  ])
  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  )
  const failed = results.find((result) => result.status === 'rejected')
  assert.ok(failed?.status === 'rejected' && failed.reason instanceof HttpError)
  assert.equal(failed.reason.status, 409)
  assert.equal((await store.read()).revision, 1)
  assert.equal((await store.update({ ...blank, revision: 1 })).revision, 2)
})

test('invalid data cannot change the saved document', async (t) => {
  const store = await openLibraryStore(await fixture())
  t.after(() => store.close())
  await store.update(populated)
  const original = await readFile(store.path, 'utf8')
  const invalid: unknown[] = [
    { ...blank, version: 2 },
    { ...blank, revision: -1 },
    { ...blank, revision: 1.5 },
    { ...blank, revision: '1' },
    { ...populated, skills: [{ ...populated.skills[0], name: '-g' }] },
    { ...populated, skills: [{ ...populated.skills[0], name: '*' }] },
    {
      ...populated,
      skills: [{ ...populated.skills[0], name: 'hidden\u200bcontrol' }],
    },
    { ...populated, skills: [...populated.skills, ...populated.skills] },
    { ...populated, collections: [] },
    {
      ...populated,
      collections: [...populated.collections, ...populated.collections],
    },
    { ...blank, extra: true },
    { ...blank, skills: [{ ...populated.skills[0], id: '', collections: [] }] },
    {
      ...blank,
      skills: [{ ...populated.skills[0], source: '\u0000', collections: [] }],
    },
    { ...blank, collections: [{ id: 'a', name: 10 }] },
    null,
  ]
  for (const value of invalid) {
    await assert.rejects(
      store.update(value),
      (error) => error instanceof HttpError && error.status === 400,
    )
  }
  assert.equal(await readFile(store.path, 'utf8'), original)
})

test('aggregate size limits reject oversized valid documents without saving', async (t) => {
  const store = await openLibraryStore(await fixture())
  t.after(() => store.close())
  await assert.rejects(
    store.update({
      ...blank,
      skills: Array.from({ length: 150 }, (_, index) => ({
        ...populated.skills[0],
        id: String(index),
        description: 'x'.repeat(8_192),
        collections: [],
      })),
    }),
    (error) => error instanceof HttpError && error.status === 413,
  )
  assert.deepEqual(await store.read(), blank)
})

test('corrupt, unsupported, and oversized existing files fail without resetting them', async () => {
  const dir = await fixture()
  for (const contents of [
    '{broken',
    JSON.stringify({ ...blank, version: 2 }),
    'x'.repeat(MAX_LIBRARY_BYTES + 1),
  ]) {
    await writeFile(join(dir, 'library.json'), contents)
    await assert.rejects(openLibraryStore(dir), /has not been reset/)
    assert.equal(await readFile(join(dir, 'library.json'), 'utf8'), contents)
    assert.deepEqual(await readdir(dir), ['library.json'])
  }
})

test('corruption after startup surfaces on reads and writes', async (t) => {
  const store = await openLibraryStore(await fixture())
  t.after(() => store.close())
  await store.update(populated)
  await writeFile(store.path, 'broken')
  await assert.rejects(store.read(), /has not been reset/)
  await assert.rejects(
    store.update({ ...blank, revision: 1 }),
    /has not been reset/,
  )
  assert.equal(await readFile(store.path, 'utf8'), 'broken')
})

test('a second store cannot take the same data directory, including its symlink', async (t) => {
  const dir = await fixture()
  const store = await openLibraryStore(dir)
  await assert.rejects(openLibraryStore(dir), (error) => {
    assert.ok(error instanceof Error)
    assert.match(error.message, /Library may already be open in process/)
    assert.match(
      error.message,
      /If you have verified that no Skill Layer instance is using this library, remove the stale lock file/,
    )
    return true
  })
  if (process.platform !== 'win32') {
    const alias = `${dir}-alias`
    t.after(() => rm(alias, { force: true }))
    await symlink(dir, alias)
    await assert.rejects(
      openLibraryStore(alias),
      /Library may already be open in process/,
    )
  }
  await store.close()
  await store.close()
  await assert.rejects(store.read(), /closed/)
  const next = await openLibraryStore(dir)
  await next.close()
})

test('a killed owner is recoverable and concurrent stale recovery has one winner', async (t) => {
  const dir = await fixture()
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    const { openLibraryStore } = await import(process.argv[1]);
    await openLibraryStore(process.argv[2]);
    process.stdout.write('ready');
    setInterval(() => {}, 1000);
  `,
      new URL('./store.js', import.meta.url).href,
      dir,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  t.after(() => {
    child.kill('SIGKILL')
  })
  await once(child.stdout, 'data')
  await assert.rejects(
    openLibraryStore(dir),
    /Library may already be open in process/,
  )
  const exited = once(child, 'exit')
  child.kill('SIGKILL')
  await exited
  const contenders = await Promise.allSettled([
    openLibraryStore(dir),
    openLibraryStore(dir),
    openLibraryStore(dir),
  ])
  const winners = contenders.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value] : [],
  )
  assert.equal(winners.length, 1)
  const winner = winners[0]
  assert.ok(winner)
  assert.deepEqual(await winner.update(populated), {
    ...populated,
    revision: 1,
  })
  await winner.close()
  assert.deepEqual(await readdir(dir), ['library.json'])
})

test('close drains queued writes before releasing the directory lock', async () => {
  const dir = await fixture()
  const store = await openLibraryStore(dir)
  const write = store.update(populated)
  const closed = store.close()
  await assert.rejects(store.update(blank), /closed/)
  await write
  await closed
  const next = await openLibraryStore(dir)
  assert.equal((await next.read()).revision, 1)
  await next.close()
})

test('browser-safe response parsers validate and return independent documents', () => {
  const parsed = parseLibrary(populated)
  parsed.skills[0]?.collections.push('extra')
  assert.deepEqual(populated.skills[0]?.collections, ['favorites'])
  assert.deepEqual(
    parseResolvedSource({
      skills: [
        {
          name: 'design',
          title: 'Design',
          description: '',
          source: 'owner/repo',
        },
      ],
    }).skills[0]?.name,
    'design',
  )
  assert.throws(() =>
    parseResolvedSource({ skills: [{ name: 'missing fields' }] }),
  )
  assert.throws(() => parseResolvedSource({ skills: [], unexpected: true }))
})

test('a dangling library symlink is an invalid existing library, never a blank one', {
  skip: process.platform === 'win32',
}, async () => {
  const dir = await fixture()
  const path = join(dir, 'library.json')
  await symlink(join(dir, 'missing-target.json'), path)
  await assert.rejects(openLibraryStore(dir), /has not been reset/)
  assert.equal((await lstat(path)).isSymbolicLink(), true)
  assert.deepEqual(await readdir(dir), ['library.json'])
})

test('revision exhaustion cannot write an unreadable library', async (t) => {
  const dir = await fixture()
  const last = { ...populated, revision: Number.MAX_SAFE_INTEGER - 1 }
  await writeFile(join(dir, 'library.json'), JSON.stringify(last))
  const store = await openLibraryStore(dir)
  t.after(() => store.close())
  const final = await store.update(last)
  assert.equal(final.revision, Number.MAX_SAFE_INTEGER)
  assert.deepEqual(await store.read(), final)
  await assert.rejects(
    store.update(final),
    (error) => error instanceof HttpError && error.status === 409,
  )
  assert.deepEqual(await store.read(), final)
})
