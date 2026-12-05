import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  collectionLink,
  linkedCollectionData,
  readCollectionLink,
} from '../shared/collection-link.js'
import { shareCollection } from '../shared/collection-sharing.js'
import type { Skill } from '../shared/library.js'

const skill: Skill = {
  id: 'one',
  name: 'frontend-design',
  title: 'frontend-design',
  description: 'Design guidance with ü and 日本',
  source: 'anthropics/skills/skills/frontend-design',
  collections: ['c1'],
}

async function link(text: string) {
  const data = linkedCollectionData(
    new URL(await collectionLink('https://skills.example', text)).hash,
  )
  assert.ok(data)
  return data
}

test('collection links round-trip a shared collection through the URL fragment', async () => {
  const text = shareCollection({ id: 'c1', name: 'Frontend' }, [skill])
  const url = await collectionLink('https://skills.example', text)
  assert.match(url, /^https:\/\/skills\.example\/#collection=[\w-]+$/)
  const shared = await readCollectionLink(await link(text))
  assert.equal(shared.name, 'Frontend')
  assert.deepEqual(shared.skills, [
    {
      name: skill.name,
      title: skill.title,
      description: skill.description,
      source: skill.source,
    },
  ])
  assert.equal(linkedCollectionData('#other=1'), null)
})

test('damaged, oversized and non-collection links are rejected with guidance', async () => {
  await assert.rejects(
    readCollectionLink('not*base64'),
    /incomplete or damaged/,
  )
  await assert.rejects(readCollectionLink('AAAA'), /incomplete or damaged/)
  await assert.rejects(
    readCollectionLink(await link('a'.repeat(600_000))),
    /too large to import/,
  )
  await assert.rejects(
    readCollectionLink(await link('{"hello":1}')),
    (error: Error) => !/damaged/.test(error.message),
  )
})

test('links that hold an invalid collection keep its specific message', async () => {
  const { id, collections, ...reference } = skill
  await assert.rejects(
    readCollectionLink(
      await link(
        JSON.stringify({ skillLayerCollection: 2, name: 'Next', skills: [] }),
      ),
    ),
    /unsupported format/,
  )
  await assert.rejects(
    readCollectionLink(
      await link(
        JSON.stringify({
          skillLayerCollection: 1,
          name: 'Twice',
          skills: [reference, reference],
        }),
      ),
    ),
    /repeated references/,
  )
  await assert.rejects(
    readCollectionLink(await link('not json')),
    /doesn’t hold a Skill Layer collection/,
  )
})
