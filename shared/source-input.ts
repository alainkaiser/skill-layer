import { ResolveError } from './resolver-error.js'

type Selector = { kind: 'name' | 'slug'; value: string }

export type GithubSource = {
  owner: string
  repo: string
  ref: string | null
  path: string
  target: 'directory' | 'file'
  selectors: Selector[]
  fullDepth: boolean
  /** A tree or blob URL can't show where a ref containing slashes ends and the path begins. */
  refFromTreeUrl: boolean
}

function isVersionPin(value: string): boolean {
  return (
    /^v?\d+(?:\.\d+)+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value) ||
    /^[0-9a-f]{40}$/i.test(value)
  )
}

const unsupported =
  'Use a public GitHub owner/repo, GitHub tree or SKILL.md URL, skills.sh owner/repo/skill link, or npx skills add command. Private, local, and other hosts are not supported.'

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new ResolveError('The source contains invalid URL encoding.')
  }
}

function hasControls(value: string): boolean {
  return /\p{Cc}|\p{Cf}/u.test(value)
}

function validatePath(path: string): void {
  if (
    path.length > 1024 ||
    hasControls(path) ||
    /[\\#?]/.test(path) ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new ResolveError('The repository path is invalid or unsupported.')
  }
}

function validateSelector(value: string): void {
  if (!value.trim() || value.length > 256 || hasControls(value)) {
    throw new ResolveError(
      'Skill selectors must be nonempty names of at most 256 characters.',
    )
  }
}

function tokenizeCommand(input: string): string[] {
  const command = input.replace(/\\\r?\n/g, ' ')
  if (hasControls(command.replaceAll('\t', ''))) {
    throw new ResolveError(
      'Paste a single npx skills add command without shell operators or expansions.',
    )
  }
  const tokens: string[] = []
  let token = ''
  let quote: "'" | '"' | null = null
  let started = false
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index]
    if (character === undefined) break
    if (character === '\\' && quote !== "'") {
      const next = command[index + 1]
      if (next === undefined)
        throw new ResolveError('The command ends with an incomplete escape.')
      token +=
        quote === '"' && !['$', '`', '"', '\\'].includes(next)
          ? `\\${next}`
          : next
      started = true
      index += 1
    } else if (quote) {
      if (character === quote) quote = null
      else if (quote === '"' && /[`$]/.test(character))
        throw new ResolveError(
          'Shell expansions are not supported. Quote literal names with single quotes.',
        )
      else token += character
    } else if (character === "'" || character === '"') {
      quote = character
      started = true
    } else if (/[;&|<>`$()]/.test(character)) {
      throw new ResolveError(
        'Paste a single npx skills add command without shell operators or expansions.',
      )
    } else if (/\s/.test(character)) {
      if (started) tokens.push(token)
      token = ''
      started = false
    } else {
      token += character
      started = true
    }
  }
  if (quote) throw new ResolveError('The command contains an unclosed quote.')
  if (started) tokens.push(token)
  return tokens
}

function parseCommand(input: string): {
  source: string
  names: string[]
  fullDepth: boolean
} {
  const tokens = tokenizeCommand(input)
  let index = 1
  if (tokens[index] === '-y' || tokens[index] === '--yes') index += 1
  if (
    !/^skills(?:@(?:latest|\d+\.\d+\.\d+(?:-[\w.-]+)?))?$/.test(
      tokens[index] ?? '',
    ) ||
    tokens[index + 1] !== 'add'
  ) {
    throw new ResolveError(
      'Only npx skills add commands are supported; paste the source link for other commands.',
    )
  }
  const source = tokens[index + 2]
  if (!source || source.startsWith('-'))
    throw new ResolveError(
      'The command needs one source immediately after add.',
    )
  index += 3
  const names: string[] = []
  let fullDepth = false
  let all = false
  while (index < tokens.length) {
    const option = tokens[index]
    index += 1
    if (option === '--full-depth') fullDepth = true
    else if (option === '--all') all = true
    else if (
      ['-g', '--global', '-y', '--yes', '-l', '--list', '--copy'].includes(
        option ?? '',
      )
    ) {
    } else if (option?.startsWith('--skill=')) {
      names.push(option.slice('--skill='.length))
    } else if (option?.startsWith('--agent=')) {
      if (!option.slice('--agent='.length))
        throw new ResolveError('The --agent option requires a value.')
    } else if (['-s', '--skill', '-a', '--agent'].includes(option ?? '')) {
      const start = index
      while (index < tokens.length && !tokens[index]?.startsWith('-')) {
        const value = tokens[index]
        if (value !== undefined && (option === '-s' || option === '--skill'))
          names.push(value)
        index += 1
      }
      if (index === start)
        throw new ResolveError(
          'The skill or agent option requires at least one value.',
        )
    } else {
      throw new ResolveError(
        'The command has an unsupported option or additional source; paste one source and optional --skill selectors.',
      )
    }
  }
  if (all && names.some((name) => name !== '*')) {
    throw new ResolveError(
      'Choose either --all or named --skill selectors, not both.',
    )
  }
  for (const name of names) validateSelector(name)
  if (names.includes('*') && names.some((name) => name !== '*')) {
    throw new ResolveError(
      'Choose either the wildcard or named skill selectors, not both.',
    )
  }
  return {
    source,
    names: [...new Set(names.filter((name) => name !== '*'))],
    fullDepth,
  }
}

export function parseSourceInput(reference: string): GithubSource {
  if (
    typeof reference !== 'string' ||
    reference.length > 8192 ||
    !reference.trim()
  ) {
    throw new ResolveError(
      'Provide one source reference of at most 8192 characters.',
    )
  }
  const input = reference.trim()
  const command = /^npx(?:\s|$)/.test(input)
    ? parseCommand(input)
    : { source: input, names: [], fullDepth: false }
  let source = command.source
  let ref: string | null = null
  let sourceSelector: Selector | null = null
  let target: GithubSource['target'] = 'directory'
  let refFromTreeUrl = false
  let parts: string[]
  if (hasControls(source) || source.includes('\\'))
    throw new ResolveError(unsupported)

  if (source.startsWith('https://')) {
    const rawPath =
      source
        .slice('https://'.length)
        .split(/[?#]/, 1)[0]
        ?.split('/')
        .slice(1) ?? []
    if (rawPath.some((part) => ['.', '..'].includes(decode(part)))) {
      throw new ResolveError(
        'Repository URLs cannot contain path traversal segments.',
      )
    }
    let url: URL
    try {
      url = new URL(source)
    } catch {
      throw new ResolveError(unsupported)
    }
    if (url.username || url.password || url.port || url.search)
      throw new ResolveError(unsupported)
    parts = url.pathname
      .replace(/^\//, '')
      .replace(/\/$/, '')
      .split('/')
      .map(decode)
    if (url.hostname === 'skills.sh' || url.hostname === 'www.skills.sh') {
      if (parts.length !== 3 || url.hash) throw new ResolveError(unsupported)
      sourceSelector = { kind: 'slug', value: parts[2] ?? '' }
      parts = parts.slice(0, 2)
    } else if (url.hostname === 'github.com') {
      const marker = parts[2]
      if (marker === 'tree' || marker === 'blob') {
        ref = parts[3] ?? null
        if (!ref || url.hash)
          throw new ResolveError(
            'A tree/blob URL must include one ref and cannot also use a fragment ref.',
          )
        refFromTreeUrl = true
        const pathParts = parts.slice(4)
        if (marker === 'blob') {
          if (pathParts.at(-1) !== 'SKILL.md')
            throw new ResolveError('A GitHub blob URL must point to SKILL.md.')
          target = 'file'
        }
        parts = [...parts.slice(0, 2), ...pathParts]
      } else if (parts.length !== 2) {
        throw new ResolveError(unsupported)
      }
      if (url.hash) {
        const fragment = url.hash.slice(1)
        const separator = fragment.indexOf('@')
        ref = decode(separator < 0 ? fragment : fragment.slice(0, separator))
        if (separator >= 0)
          sourceSelector = {
            kind: 'name',
            value: decode(fragment.slice(separator + 1)),
          }
      }
    } else throw new ResolveError(unsupported)
  } else {
    source = source.replace(/^github:/, '')
    const hash = source.indexOf('#')
    if (hash >= 0) {
      const fragment = source.slice(hash + 1)
      source = source.slice(0, hash)
      const separator = fragment.indexOf('@')
      ref = decode(separator < 0 ? fragment : fragment.slice(0, separator))
      if (separator >= 0)
        sourceSelector = {
          kind: 'name',
          value: decode(fragment.slice(separator + 1)),
        }
    }
    const selectorMatch = /^([^/]+\/[^/@]+)@(.+)$/.exec(source)
    if (selectorMatch) {
      const [, repository = '', suffix = ''] = selectorMatch
      source = repository
      if (ref === null && !sourceSelector && isVersionPin(suffix)) ref = suffix
      else if (sourceSelector)
        throw new ResolveError(
          'Specify the skill selector only once in a source.',
        )
      else sourceSelector = { kind: 'name', value: suffix }
    }
    parts = source.replace(/\/$/, '').split('/')
  }
  const owner = parts[0] ?? ''
  const repo = (parts[1] ?? '').replace(/\.git$/, '')
  if (
    !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(owner) ||
    !/^[a-zA-Z0-9._-]{1,100}$/.test(repo) ||
    repo === '.' ||
    repo === '..'
  )
    throw new ResolveError(unsupported)
  const path = parts.slice(2).join('/')
  if (path) validatePath(path)
  if (
    ref !== null &&
    (!ref ||
      ref.length > 256 ||
      hasControls(ref) ||
      /[\\#?\s]/.test(ref) ||
      ref.split('/').some((part) => !part || part === '.' || part === '..'))
  ) {
    throw new ResolveError(
      'The Git ref is invalid. Use owner/repo/path#branch for branches containing slashes.',
    )
  }
  if (sourceSelector) validateSelector(sourceSelector.value)
  if (sourceSelector && command.names.length) {
    throw new ResolveError(
      'Use either a selector in the source link or --skill names, not both.',
    )
  }
  return {
    owner: owner.toLowerCase(),
    repo: repo.toLowerCase(),
    ref,
    path,
    target,
    selectors: sourceSelector
      ? [sourceSelector]
      : command.names.map((value) => ({ kind: 'name', value })),
    fullDepth: command.fullDepth,
    refFromTreeUrl,
  }
}

export function canonicalSource(
  source: GithubSource,
  skillPath: string,
): string {
  const directory = skillPath.split('/').slice(0, -1).join('/')
  const path = `${source.owner}/${source.repo}${directory ? `/${directory}` : ''}`
  if (path.includes(':') || /(?:github|gitlab)\.com\//.test(path)) {
    throw new ResolveError(
      'This repository path is ambiguous to the skills CLI and cannot produce a reliable install command.',
      422,
    )
  }
  return `${path}${source.ref ? `#${encodeURIComponent(source.ref)}` : ''}`
}
