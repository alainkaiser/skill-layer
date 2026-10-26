import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  availableCollectionName,
  existingSharedCollection,
  MAX_COLLECTION_BYTES,
  parseSharedCollection,
  prepareCollectionImport,
  readSharedCollection,
  type SharedCollection,
  shareCollection,
} from '../shared/collection-sharing.js'
import type { LibraryDocument, SkillReference } from '../shared/library.js'

const reference: SkillReference = {
  name: 'Design & UX',
  title: 'Design',
  description: 'Shared description.',
  source: 'owner/repo/skills/design#feature%2Fnew',
}
const shared: SharedCollection = {
  skillLayerCollection: 1,
  name: 'Frontend',
  skills: [reference],
}
const blank: LibraryDocument = {
  version: 1,
  revision: 0,
  collections: [],
  skills: [],
}

test('sharing exports only one collection and portable references with exact pins', () => {
  const library: LibraryDocument = {
    ...blank,
    revision: 12,
    collections: [
      { id: 'a', name: 'Frontend' },
      { id: 'b', name: 'Private collection' },
    ],
    skills: [
      { ...reference, id: 'local-id', collections: ['a', 'b'] },
      { ...reference, name: 'other', id: 'other-id', collections: ['b'] },
    ],
  }
  const text = shareCollection(library.collections[0], library.skills)
  assert.deepEqual(JSON.parse(text), shared)
  assert.deepEqual(readSharedCollection(text), shared)
  assert.equal(text.includes('local-id'), false)
  assert.equal(text.includes('Private collection'), false)
})

test('near-limit collections remain shareable when indentation would exceed the payload budget', () => {
  const skills = Array.from({ length: 1000 }, (_, index) => ({
    ...reference,
    name: `skill-${index}`,
    description: '',
  }))
  const overhead = Buffer.byteLength(JSON.stringify({ ...shared, skills }))
  const size = Math.floor((MAX_COLLECTION_BYTES - overhead) / skills.length)
  const payload = parseSharedCollection({
    ...shared,
    skills: skills.map((skill) => ({
      ...skill,
      description: 'x'.repeat(size),
    })),
  })
  assert.ok(
    Buffer.byteLength(JSON.stringify(payload, null, 2)) > MAX_COLLECTION_BYTES,
  )
  const exported = shareCollection(
    { id: 'one', name: payload.name },
    payload.skills.map((skill, index) => ({
      ...skill,
      id: `id-${index}`,
      collections: ['one'],
    })),
  )
  assert.ok(Buffer.byteLength(exported) <= MAX_COLLECTION_BYTES)
  assert.deepEqual(readSharedCollection(exported), payload)
})

test('imports reuse exact references and preserve recipient metadata and memberships', () => {
  const current: LibraryDocument = {
    ...blank,
    collections: [{ id: 'existing', name: 'Design' }],
    skills: [
      {
        ...reference,
        title: 'My design title',
        description: 'My notes.',
        id: 'saved',
        collections: ['existing'],
      },
    ],
  }
  const snapshot = structuredClone(current)
  const result = prepareCollectionImport(current, {
    ...shared,
    skills: [
      reference,
      { ...reference, name: 'Backend', source: 'other/repo/backend' },
    ],
  })
  assert.deepEqual(current, snapshot)
  assert.deepEqual(result.library.skills[0], {
    ...current.skills[0],
    collections: ['existing', result.collection.id],
  })
  assert.equal(result.library.skills.length, 2)
  assert.deepEqual(result.library.skills[1].collections, [result.collection.id])
  assert.notEqual(result.library.skills[1].id, 'saved')
  assert.equal(result.library.skills[1].source, 'other/repo/backend')
})

test('identical imports reuse the collection without a write or metadata overwrite', () => {
  const first = prepareCollectionImport(blank, shared)
  const second = prepareCollectionImport(first.library, {
    ...shared,
    name: 'frontend',
    skills: [{ ...reference, description: 'Changed sender description.' }],
  })
  assert.equal(second.library, first.library)
  assert.equal(second.collection.id, first.collection.id)
  assert.equal(second.library.skills[0].description, reference.description)
})

test('name conflicts suggest an editable alternative and never merge different members', () => {
  const first = prepareCollectionImport(blank, { ...shared, skills: [] })
  assert.equal(existingSharedCollection(first.library, shared), undefined)
  assert.throws(
    () => prepareCollectionImport(first.library, shared),
    /different collection/,
  )
  const name = availableCollectionName(first.library, shared)
  assert.equal(name, 'Frontend (imported)')
  const added = prepareCollectionImport(first.library, { ...shared, name })
  assert.deepEqual(added.library.skills[0].collections, [added.collection.id])
  assert.equal(availableCollectionName(added.library, shared), name)
  assert.equal(
    prepareCollectionImport(added.library, { ...shared, name }).library,
    added.library,
  )
  assert.equal(
    existingSharedCollection(added.library, { ...shared, name: 'Another' }),
    undefined,
  )
})

test('empty collections can be shared and imported without adding references', () => {
  const empty = { ...shared, skills: [] }
  const result = prepareCollectionImport(
    blank,
    readSharedCollection(
      shareCollection({ id: 'empty', name: shared.name }, []),
    ),
  )
  assert.deepEqual(result.library.skills, [])
  assert.equal(result.library.collections.length, 1)
  assert.equal(
    prepareCollectionImport(result.library, empty).collection.id,
    result.collection.id,
  )
})

test('shared sources must round-trip as canonical GitHub references', () => {
  for (const source of [
    'owner/repo',
    'owner/repo/nested/with space',
    'owner/repo#v1.2.3',
    'owner/repo/path#feature%2Fnew',
  ])
    assert.equal(
      parseSharedCollection({ ...shared, skills: [{ ...reference, source }] })
        .skills[0].source,
      source,
    )
  for (const source of [
    '../local',
    '/tmp/skills',
    'file:///tmp/a',
    'https://example.com/skills',
    'npx skills add owner/repo',
    'https://github.com/owner/repo',
    'owner/repo/path#main@other',
    'owner/repo/../else',
    'owner/repo/skills/github.com/other/repo',
    'owner/repo/skills/gitlab.com/other/repo',
    'owner/repo/a:b',
    'owner/repo#feature/new',
    'owner/repo#%ZZ',
  ])
    assert.throws(() =>
      parseSharedCollection({ ...shared, skills: [{ ...reference, source }] }),
    )
})

test('invalid shared schemas and unsafe names reject the entire collection', () => {
  const invalid: unknown[] = [
    null,
    [],
    {},
    { ...shared, skillLayerCollection: 2 },
    { ...shared, id: 'local' },
    { ...shared, name: ' ' },
    { ...shared, name: 'x'.repeat(201) },
    { ...shared, skills: [reference, reference] },
    { ...shared, skills: [reference, { ...reference, name: '-option' }] },
    { ...shared, skills: [{ ...reference, name: '*' }] },
    { ...shared, skills: [{ ...reference, collections: ['local'] }] },
    { ...shared, skills: [{ ...reference, name: 'bad\u0000name' }] },
  ]
  for (const value of invalid) assert.throws(() => parseSharedCollection(value))
  assert.throws(
    () => readSharedCollection('{incomplete'),
    /complete collection/,
  )
})

test('collection payload limits count UTF-8 bytes and accept the exact boundary', () => {
  const text = JSON.stringify(shared)
  const size = Buffer.byteLength(text)
  assert.deepEqual(
    readSharedCollection(`${text}${' '.repeat(MAX_COLLECTION_BYTES - size)}`),
    shared,
  )
  assert.throws(
    () =>
      readSharedCollection(
        `${text}${' '.repeat(MAX_COLLECTION_BYTES - size + 1)}`,
      ),
    /too large/,
  )
  assert.throws(
    () => readSharedCollection('é'.repeat(MAX_COLLECTION_BYTES / 2 + 1)),
    /too large/,
  )
  assert.throws(
    () =>
      parseSharedCollection({
        ...shared,
        skills: Array.from({ length: 1001 }, (_, i) => ({
          ...reference,
          name: `skill-${i}`,
        })),
      }),
    /1,000/,
  )
  assert.throws(
    () =>
      parseSharedCollection({
        ...shared,
        skills: Array.from({ length: 70 }, (_, i) => ({
          ...reference,
          name: `skill-${i}`,
          description: 'x'.repeat(8192),
        })),
      }),
    /too large/,
  )
})

test('imports respect library entry and byte capacity without mutating existing data', () => {
  const full: LibraryDocument = {
    ...blank,
    skills: Array.from({ length: 1000 }, (_, i) => ({
      ...reference,
      name: `skill-${i}`,
      id: `id-${i}`,
      collections: [],
    })),
  }
  assert.throws(() => prepareCollectionImport(full, shared), /1,000-skill/)
  assert.equal(
    prepareCollectionImport(full, { ...shared, skills: [full.skills[0]] })
      .library.skills.length,
    1000,
  )
  const collections = Array.from({ length: 1000 }, (_, i) => ({
    id: `id-${i}`,
    name: `Collection ${i}`,
  }))
  assert.throws(
    () => prepareCollectionImport({ ...blank, collections }, shared),
    /1,000 collections/,
  )
  const heavy = {
    ...blank,
    skills: full.skills
      .slice(0, 122)
      .map((skill) => ({ ...skill, description: 'x'.repeat(8192) })),
  }
  const original = structuredClone(heavy)
  const large = {
    ...shared,
    skills: Array.from({ length: 10 }, (_, i) => ({
      ...reference,
      name: `new-${i}`,
      description: 'x'.repeat(8192),
    })),
  }
  assert.throws(() => prepareCollectionImport(heavy, large), /1 MiB/)
  assert.deepEqual(heavy, original)
})
