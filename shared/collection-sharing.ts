import type {
  Collection,
  LibraryDocument,
  Skill,
  SkillReference,
} from './library.js'
import {
  hasControlCharacters,
  MAX_LIBRARY_BYTES,
  parseLibrary,
  parseSkillReference,
} from './library-schema.js'
import { canonicalSource, parseSourceInput } from './source-input.js'

export const MAX_COLLECTION_BYTES = 524_288
export type SharedCollection = {
  skillLayerCollection: 1
  name: string
  skills: SkillReference[]
}

export function referenceKey(skill: SkillReference): string {
  return JSON.stringify([skill.source, skill.name])
}

export function parseSharedCollection(value: unknown): SharedCollection {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !('skillLayerCollection' in value) ||
    !('name' in value) ||
    !('skills' in value) ||
    Object.keys(value).some(
      (key) => !['skillLayerCollection', 'name', 'skills'].includes(key),
    )
  ) {
    throw new Error('Paste the complete collection copied from Skill Layer.')
  }
  if (value.skillLayerCollection !== 1)
    throw new Error(
      'This collection uses an unsupported format. Update Skill Layer and try again.',
    )
  if (
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.trim().length > 200 ||
    hasControlCharacters(value.name)
  )
    throw new Error('Give the collection a name of 1–200 characters.')
  if (!Array.isArray(value.skills) || value.skills.length > 1000)
    throw new Error('A shared collection can contain up to 1,000 skills.')
  const skills = value.skills.map((entry, index) => {
    try {
      const skill = parseSkillReference(entry)
      const source = parseSourceInput(skill.source)
      if (
        source.selectors.length ||
        source.fullDepth ||
        source.target !== 'directory' ||
        canonicalSource(
          source,
          source.path ? `${source.path}/SKILL.md` : 'SKILL.md',
        ) !== skill.source
      )
        throw new Error(
          'Use the GitHub reference copied by Skill Layer, not a link or command.',
        )
      return skill
    } catch (error) {
      throw new Error(
        `Skill ${index + 1}: ${error instanceof Error ? error.message : 'Invalid reference.'}`,
      )
    }
  })
  if (new Set(skills.map(referenceKey)).size !== skills.length)
    throw new Error(
      'This collection contains repeated references. Ask the sender to copy it again.',
    )
  const result: SharedCollection = {
    skillLayerCollection: 1,
    name: value.name.trim(),
    skills,
  }
  if (
    new TextEncoder().encode(JSON.stringify(result)).length >
    MAX_COLLECTION_BYTES
  )
    throw new Error(
      'This collection is too large to share (maximum 512 KiB). Split it into smaller collections.',
    )
  return result
}

export function readSharedCollection(text: string): SharedCollection {
  if (new TextEncoder().encode(text).length > MAX_COLLECTION_BYTES)
    throw new Error(
      'This collection is too large to import (maximum 512 KiB). Ask for a smaller collection.',
    )
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error(
      'Paste the complete collection copied from Skill Layer. The text is incomplete or isn’t valid JSON.',
    )
  }
  return parseSharedCollection(value)
}

export function shareCollection(
  collection: Collection,
  skills: Skill[],
): string {
  const references = new Map<string, SkillReference>()
  for (const skill of skills) {
    if (skill.collections.includes(collection.id)) {
      const { name, title, description, source } = skill
      references.set(referenceKey(skill), { name, title, description, source })
    }
  }
  const payload = parseSharedCollection({
    skillLayerCollection: 1,
    name: collection.name,
    skills: [...references.values()],
  })
  const text = JSON.stringify(payload, null, 2)
  return new TextEncoder().encode(text).length <= MAX_COLLECTION_BYTES
    ? text
    : JSON.stringify(payload)
}

export function existingSharedCollection(
  library: LibraryDocument,
  shared: SharedCollection,
): Collection | undefined {
  const keys = new Set(shared.skills.map(referenceKey))
  return library.collections.find((collection) => {
    if (collection.name.trim().toLowerCase() !== shared.name.toLowerCase())
      return false
    const members = new Set(
      library.skills
        .filter((skill) => skill.collections.includes(collection.id))
        .map(referenceKey),
    )
    return (
      members.size === keys.size && [...members].every((key) => keys.has(key))
    )
  })
}

export function availableCollectionName(
  library: LibraryDocument,
  shared: SharedCollection,
): string {
  const { name } = shared
  const names = new Set(
    library.collections.map((item) => item.name.trim().toLowerCase()),
  )
  if (
    !names.has(name.toLowerCase()) ||
    existingSharedCollection(library, shared)
  )
    return name
  for (let index = 1; ; index++) {
    const suffix = index === 1 ? ' (imported)' : ` (imported ${index})`
    const candidate = `${name.slice(0, 200 - suffix.length)}${suffix}`
    if (
      !names.has(candidate.toLowerCase()) ||
      existingSharedCollection(library, { ...shared, name: candidate })
    )
      return candidate
  }
}

export function prepareCollectionImport(
  library: LibraryDocument,
  shared: SharedCollection,
): { library: LibraryDocument; collection: Collection } {
  const existing = existingSharedCollection(library, shared)
  if (existing) return { library, collection: existing }
  if (
    library.collections.some(
      (item) => item.name.trim().toLowerCase() === shared.name.toLowerCase(),
    )
  )
    throw new Error(
      'A different collection already uses this name. Choose another name.',
    )
  const collection = { id: crypto.randomUUID(), name: shared.name }
  if (library.collections.length >= 1000)
    throw new Error(
      'Your library already has 1,000 collections. Remove one before importing another.',
    )
  const remaining = new Map(
    shared.skills.map((skill) => [referenceKey(skill), skill]),
  )
  const skills = library.skills.map((skill) => {
    if (!remaining.delete(referenceKey(skill))) return skill
    return { ...skill, collections: [...skill.collections, collection.id] }
  })
  if (skills.length + remaining.size > 1000)
    throw new Error(
      'This collection would exceed your library’s 1,000-skill limit. Free up space or import a smaller collection.',
    )
  const next = parseLibrary({
    ...library,
    collections: [...library.collections, collection],
    skills: [
      ...skills,
      ...[...remaining.values()].map((skill) => ({
        ...skill,
        id: crypto.randomUUID(),
        collections: [collection.id],
      })),
    ],
  })
  if (
    new TextEncoder().encode(
      `${JSON.stringify({ ...next, revision: next.revision + 1 })}\n`,
    ).length > MAX_LIBRARY_BYTES
  )
    throw new Error(
      'This collection would exceed your library’s 1 MiB limit. Free up space or import a smaller collection.',
    )
  return { library: next, collection }
}
