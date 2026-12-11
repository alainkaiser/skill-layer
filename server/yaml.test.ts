import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDocument } from 'yaml'
import { parseYaml } from './yaml.js'

test('duplicate keys are rejected exactly as the yaml package rejects them', () => {
  for (const source of [
    'name: a\nname: b',
    'name: a\n"name": b',
    "name: a\n'name': b",
    'metadata:\n  x: 1\n  x: 2',
    'list:\n  - a: 1\n    a: 2',
    '1: a\n"1": b',
    '? [a]\n: 1\n? [a]\n: 2',
    '~: a\nnull: b',
    'a: &x 1\nb: *x',
    'name: a\ndescription: b',
  ]) {
    const library = parseDocument(source, { strict: true, uniqueKeys: true })
    const rejected = library.errors.length + library.warnings.length > 0
    assert.equal(
      (() => {
        try {
          parseYaml(source)
          return false
        } catch {
          return true
        }
      })(),
      rejected,
      source,
    )
  }
})

test('a mapping with thousands of keys parses in linear time', () => {
  const source = Array.from({ length: 32_000 }, (_, i) => `k${i}: 1`).join('\n')
  const started = performance.now()
  assert.equal(Object.keys(parseYaml(source) as object).length, 32_000)
  assert.ok(performance.now() - started < 2_000)
})
