import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLibrary } from '../shared/library-schema.js'

test('library text rejects unpaired surrogates that PostgreSQL cannot store', () => {
  const document = {
    version: 1,
    revision: 0,
    skills: [],
    collections: [{ id: 'one', name: '\ud800' }],
  }
  assert.throws(() => parseLibrary(document))
  assert.equal(
    parseLibrary({ ...document, collections: [{ id: 'one', name: '😀' }] })
      .collections[0].name,
    '😀',
  )
})
