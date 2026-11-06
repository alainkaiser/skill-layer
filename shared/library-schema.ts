import type {
  Collection,
  LibraryDocument,
  ResolvedSource,
  Skill,
  SkillReference,
} from './library.js'

export const MAX_LIBRARY_BYTES = 1_048_576
export const MAX_REFERENCE_LENGTH = 4_096
export const REFERENCE_TOO_LONG_MESSAGE = `This reference is too long (maximum ${MAX_REFERENCE_LENGTH.toLocaleString('en-US')} characters). Paste a shorter link or install command.`
const MAX_ENTRIES = 1_000

export function hasControlCharacters(
  value: string,
  allowWhitespace = false,
): boolean {
  return /[\p{Cc}\p{Cf}]/u.test(
    allowWhitespace ? value.replace(/[\r\n\t]/g, '') : value,
  )
}

function object(value: unknown, keys: string[], label: string) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`)
  }
  if (Object.keys(value).some((key) => !keys.includes(key))) {
    throw new Error(`${label} contains unsupported fields.`)
  }
  return value
}

function text(
  value: unknown,
  label: string,
  max: number,
  empty = false,
): string {
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    value.length > max ||
    (!empty && !value.trim()) ||
    hasControlCharacters(value, true)
  ) {
    throw new Error(
      `${label} must be ${empty ? 'a' : 'a nonempty'} string of at most ${max} characters.`,
    )
  }
  return value
}

function identifier(value: unknown, label: string, max = 200): string {
  const result = text(value, label, max)
  if (/[\r\n\t]/.test(result) || result.trim() !== result) {
    throw new Error(
      `${label} must not contain surrounding whitespace or control characters.`,
    )
  }
  return result
}

function entries(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > MAX_ENTRIES) {
    throw new Error(
      `${label} must be an array of at most ${MAX_ENTRIES} entries.`,
    )
  }
  return value
}

function unique(values: string[], label: string) {
  if (new Set(values).size !== values.length) {
    throw new Error(`${label} must be unique.`)
  }
}

function referenceFields(value: object): SkillReference {
  const name = identifier(
    'name' in value ? value.name : undefined,
    'Skill name',
    256,
  )
  if (name.startsWith('-') || name === '*')
    throw new Error('Skill name must not be an option or wildcard.')
  return {
    name,
    title: text('title' in value ? value.title : undefined, 'Skill title', 256),
    description: text(
      'description' in value ? value.description : undefined,
      'Skill description',
      8_192,
      true,
    ),
    source: identifier(
      'source' in value ? value.source : undefined,
      'Skill source',
      MAX_REFERENCE_LENGTH,
    ),
  }
}

export function parseSkillReference(value: unknown): SkillReference {
  return referenceFields(
    object(
      value,
      ['name', 'title', 'description', 'source'],
      'Skill reference',
    ),
  )
}

export function parseResolvedSource(value: unknown): ResolvedSource {
  const result = object(value, ['skills'], 'Resolved source')
  return {
    skills: entries(
      'skills' in result ? result.skills : undefined,
      'Resolved skills',
    ).map(parseSkillReference),
  }
}

export function parseLibrary(value: unknown): LibraryDocument {
  const input = object(
    value,
    ['version', 'revision', 'skills', 'collections'],
    'Library',
  )
  if (!('version' in input) || input.version !== 1) {
    throw new Error('Unsupported library version; expected version 1.')
  }
  if (
    !('revision' in input) ||
    typeof input.revision !== 'number' ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0
  ) {
    throw new Error('Library revision must be a nonnegative safe integer.')
  }
  const collections: Collection[] = entries(
    'collections' in input ? input.collections : undefined,
    'Collections',
  ).map((entry) => {
    const collection = object(entry, ['id', 'name'], 'Collection')
    return {
      id: identifier(
        'id' in collection ? collection.id : undefined,
        'Collection id',
      ),
      name: text(
        'name' in collection ? collection.name : undefined,
        'Collection name',
        200,
      ),
    }
  })
  unique(
    collections.map((collection) => collection.id),
    'Collection ids',
  )
  const collectionIds = new Set(collections.map((collection) => collection.id))
  const skills: Skill[] = entries(
    'skills' in input ? input.skills : undefined,
    'Skills',
  ).map((entry) => {
    const skill = object(
      entry,
      ['id', 'name', 'title', 'description', 'source', 'collections'],
      'Skill',
    )
    const memberships = entries(
      'collections' in skill ? skill.collections : undefined,
      'Skill collections',
    ).map((id) => identifier(id, 'Collection id'))
    unique(memberships, 'Skill collection ids')
    if (memberships.some((id) => !collectionIds.has(id))) {
      throw new Error(
        'Every skill collection must refer to an existing collection.',
      )
    }
    return {
      ...referenceFields(skill),
      id: identifier('id' in skill ? skill.id : undefined, 'Skill id'),
      collections: memberships,
    }
  })
  unique(
    skills.map((skill) => skill.id),
    'Skill ids',
  )
  return { version: 1, revision: input.revision, skills, collections }
}
