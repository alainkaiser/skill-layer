import { parseDocument } from 'yaml'
import type { ResolvedSource, SkillReference } from '../shared/library.js'
import { ResolveError } from '../shared/resolver-error.js'
import {
  canonicalSource,
  type GithubSource,
  parseSourceInput,
} from '../shared/source-input.js'
import {
  encodePath,
  githubReader,
  isRecord,
  limits,
} from './resolver-github.js'

export { ResolveError } from '../shared/resolver-error.js'

const skippedDirectories = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '__pycache__',
])

function skillPaths(data: unknown, source: GithubSource): string[] {
  if (
    !isRecord(data) ||
    !Array.isArray(data.tree) ||
    typeof data.truncated !== 'boolean'
  ) {
    throw new ResolveError('GitHub returned malformed tree metadata.', 502)
  }
  if (data.truncated || data.tree.length > limits.treeEntries) {
    throw new ResolveError(
      'The repository tree exceeds the discovery limit. Use a smaller repository.',
      422,
    )
  }
  const paths = new Set<string>()
  for (const entry of data.tree) {
    if (
      !isRecord(entry) ||
      typeof entry.path !== 'string' ||
      typeof entry.type !== 'string' ||
      typeof entry.mode !== 'string'
    ) {
      throw new ResolveError('GitHub returned a malformed tree entry.', 502)
    }
    const parts = entry.path.split('/')
    if (parts.at(-1) !== 'SKILL.md') continue
    if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode))
      continue
    if (
      source.target === 'file'
        ? entry.path !== source.path
        : source.path && !entry.path.startsWith(`${source.path}/`)
    )
      continue
    if (parts.some((part) => skippedDirectories.has(part))) continue
    if (
      entry.path.length > 1024 ||
      /[\\#?\p{Cc}\p{Cf}]/u.test(entry.path) ||
      parts.some((part) => !part || part === '.' || part === '..')
    ) {
      throw new ResolveError(
        'A discovered skill has an unsupported repository path.',
        422,
      )
    }
    if (
      typeof entry.size !== 'number' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0
    )
      throw new ResolveError('GitHub returned an invalid skill file size.', 502)
    if (entry.size > limits.skillBytes)
      throw new ResolveError(
        'A SKILL.md exceeds the 256 KiB size limit. Use a smaller skill.',
        422,
      )
    paths.add(entry.path)
  }
  const direct = source.path ? `${source.path}/SKILL.md` : 'SKILL.md'
  if (!source.fullDepth && source.target === 'directory' && paths.has(direct))
    return [direct]
  if (paths.size > limits.skills)
    throw new ResolveError(
      'This source has more than 100 skills. Use a link to a specific skill directory.',
      422,
    )
  return [...paths].sort()
}

function parseMetadata(
  content: string,
  path: string,
): { name: string; description: string; internal: boolean } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  const yaml = match?.[1]
  if (yaml === undefined)
    throw new ResolveError(
      `${path}: expected YAML frontmatter delimited by ---.`,
      422,
    )
  if (Buffer.byteLength(yaml, 'utf8') > limits.frontmatterBytes)
    throw new ResolveError(`${path}: frontmatter exceeds 32 KiB.`, 422)
  let data: unknown
  try {
    const document = parseDocument(yaml, { uniqueKeys: true, strict: true })
    if (document.errors.length || document.warnings.length)
      throw new Error('Invalid YAML')
    data = document.toJS({ maxAliasCount: 50 })
  } catch {
    throw new ResolveError(
      `${path}: malformed or unsupported YAML frontmatter.`,
      422,
    )
  }
  if (!isRecord(data))
    throw new ResolveError(`${path}: frontmatter must be a YAML mapping.`, 422)
  if (
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    data.name.length > 256 ||
    /[\p{Cc}\p{Cf}]/u.test(data.name)
  ) {
    throw new ResolveError(
      `${path}: name must be a nonempty string of at most 256 characters without control characters.`,
      422,
    )
  }
  if (data.name.startsWith('-') || data.name === '*') {
    throw new ResolveError(
      `${path}: name cannot start with - or equal * because the skills CLI would treat it as an option or wildcard.`,
      422,
    )
  }
  if (
    typeof data.description !== 'string' ||
    !data.description.trim() ||
    data.description.length > 8192 ||
    /[\p{Cf}]/u.test(data.description) ||
    /[\p{Cc}]/u.test(data.description.replace(/[\r\n\t]/g, ''))
  ) {
    throw new ResolveError(
      `${path}: description must be a nonempty string of at most 8192 characters without control characters.`,
      422,
    )
  }
  if (data.metadata !== undefined && !isRecord(data.metadata))
    throw new ResolveError(`${path}: metadata must be a YAML mapping.`, 422)
  return {
    name: data.name,
    description: data.description,
    internal: isRecord(data.metadata) && data.metadata.internal === true,
  }
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function createSkillsResolver(
  fetcher: typeof fetch,
  timeoutMs = limits.timeoutMs,
  token?: string,
) {
  return async (
    reference: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<ResolvedSource> => {
    let source = parseSourceInput(reference)
    const controller = new AbortController()
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(timeoutMs),
      ...(options.signal ? [options.signal] : []),
    ])
    const reader = githubReader(fetcher, signal, token)
    try {
      const base = `https://api.github.com/repos/${source.owner}/${source.repo}`
      const repository = await reader.json(base)
      if (
        !isRecord(repository) ||
        typeof repository.private !== 'boolean' ||
        typeof repository.default_branch !== 'string' ||
        !repository.default_branch ||
        repository.default_branch.length > 256
      ) {
        throw new ResolveError(
          'GitHub returned malformed repository metadata.',
          502,
        )
      }
      if (repository.private)
        throw new ResolveError(
          'Private repositories are not supported. Use a public GitHub source.',
          400,
        )
      const parsed = source
      const segments = parsed.path ? parsed.path.split('/') : []
      const longestRef = parsed.refFromTreeUrl
        ? segments.length - (parsed.target === 'file' ? 1 : 0)
        : 0
      let commit: string
      for (let taken = 0; ; taken++) {
        source = taken
          ? {
              ...parsed,
              ref: [parsed.ref, ...segments.slice(0, taken)].join('/'),
              path: segments.slice(taken).join('/'),
            }
          : parsed
        try {
          commit = await reader.text(
            `${base}/commits/${encodeURIComponent(source.ref ?? repository.default_branch)}`,
            128,
            'application/vnd.github.sha',
          )
          break
        } catch (error) {
          if (
            taken >= longestRef ||
            !(error instanceof ResolveError && error.status === 404)
          )
            throw error
        }
      }
      if (!/^[a-f0-9]{40,64}$/.test(commit)) {
        throw new ResolveError(
          'GitHub returned malformed commit metadata.',
          502,
        )
      }
      const tree = await reader.json(
        `${base}/git/trees/${commit}?recursive=1`,
        limits.treeBytes,
      )
      const paths = skillPaths(tree, source)
      if (!paths.length)
        throw new ResolveError(
          'No SKILL.md files were found at this source. Check the repository path and ref.',
          422,
        )
      const discovered: Array<SkillReference & { internal: boolean }> = []
      for (let index = 0; index < paths.length; index += 4) {
        const batch = await Promise.all(
          paths.slice(index, index + 4).map(async (path) => {
            const content = await reader.text(
              `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${commit}/${encodePath(path)}`,
              limits.skillBytes,
            )
            const metadata = parseMetadata(content, path)
            return {
              name: metadata.name,
              title: metadata.name,
              description: metadata.description,
              source: canonicalSource(source, path),
              internal: metadata.internal,
            }
          }),
        )
        discovered.push(...batch)
      }
      const selected = new Set<SkillReference>()
      if (source.selectors.length) {
        for (const selector of source.selectors) {
          const matches = discovered.filter((skill) =>
            selector.kind === 'slug'
              ? slug(skill.name) === selector.value.toLowerCase()
              : skill.name.toLowerCase() === selector.value.toLowerCase(),
          )
          if (!matches.length)
            throw new ResolveError(
              'A requested skill was not found. Check its exact frontmatter name or use the repository link to discover available skills.',
              400,
            )
          if (matches.length > 1)
            throw new ResolveError(
              'A requested skill matches more than one directory. Paste a GitHub link to the specific skill directory.',
              400,
            )
          for (const skill of matches) selected.add(skill)
        }
      } else {
        for (const skill of discovered) if (!skill.internal) selected.add(skill)
      }
      if (!selected.size)
        throw new ResolveError(
          'This source contains only internal skills. Request one explicitly with --skill and its exact name.',
          422,
        )
      return {
        skills: discovered
          .filter((skill) => selected.has(skill))
          .map(({ internal: _internal, ...skill }) => skill),
      }
    } finally {
      controller.abort()
    }
  }
}

export async function resolveSkills(
  reference: string,
  { signal, token }: { signal?: AbortSignal; token?: string } = {},
): Promise<ResolvedSource> {
  return createSkillsResolver(
    fetch,
    limits.timeoutMs,
    token,
  )(reference, {
    signal,
  })
}
