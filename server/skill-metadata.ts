import { posix } from 'node:path'
import { parseDocument } from 'yaml'
import { hasControlCharacters } from '../shared/library-schema.js'

export type SkillProblem = { kind: 'metadata' | 'portability'; message: string }
export type SkillFlags = {
  manualOnly: boolean
  hiddenFromMenu: boolean
  pathScoped: boolean
  userInvocableNotTrue: boolean
  pathsField: boolean
}
export type SkillMetadata = {
  name: string
  problems: SkillProblem[]
  flags: SkillFlags
  fields: Record<string, unknown> | null
  body: string
}
export type CodexReading =
  | { status: 'loaded'; name: string }
  | { status: 'skipped'; reason: string }

const specName = /^[\p{Ll}\p{Nd}]+(?:-[\p{Ll}\p{Nd}]+)*$/u
const grokBuildColors = [
  'default',
  'green',
  'cyan',
  'blue',
  'purple',
  'magenta',
  'orange',
  'yellow',
  'red',
  'brand',
]
const claudeBooleans = /^(?:true|false|yes|no|on|off|1|0)$/i

export function parseYaml(source: string): unknown {
  const document = parseDocument(source, { strict: true, uniqueKeys: true })
  if (document.errors.length || document.warnings.length)
    throw new Error('Invalid YAML')
  return document.toJS({ maxAliasCount: 50 })
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function isStringList(value: unknown): boolean {
  return (
    typeof value === 'string' ||
    (Array.isArray(value) && value.every((item) => typeof item === 'string'))
  )
}

/** Parses SKILL.md frontmatter and reports every independent metadata or portability problem. */
export function readMetadata(content: string, folder: string): SkillMetadata {
  const flags: SkillFlags = {
    manualOnly: false,
    hiddenFromMenu: false,
    pathScoped: false,
    userInvocableNotTrue: false,
    pathsField: false,
  }
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  const result = (
    problems: SkillProblem[],
    fields: Record<string, unknown> | null = null,
    name = folder,
  ): SkillMetadata => ({
    name,
    problems,
    flags,
    fields,
    body: match ? content.slice(match[0].length) : content,
  })
  if (!match)
    return result([
      {
        kind: 'metadata',
        message:
          'No YAML frontmatter. Claude Code and the Grok Build CLI fall back to the folder name and the start of the body; Codex, Grok Build and the Agent Skills format require name and description.',
      },
    ])
  if (Buffer.byteLength(match[1]) > 32_768)
    return result([
      {
        kind: 'metadata',
        message: 'Frontmatter exceeds the 32 KiB audit limit.',
      },
    ])
  let value: unknown
  try {
    value = parseYaml(match[1])
  } catch {
    return result([
      {
        kind: 'metadata',
        message:
          'Frontmatter YAML doesn’t parse. Claude Code loads such a skill with no fields set; other tools may skip it.',
      },
    ])
  }
  if (!isMapping(value))
    return result([
      { kind: 'metadata', message: 'Frontmatter must be a YAML mapping.' },
    ])
  const fields = value
  const problems: SkillProblem[] = []
  const metadata = (message: string) =>
    problems.push({ kind: 'metadata', message })
  const portability = (message: string) =>
    problems.push({ kind: 'portability', message })

  let name = folder
  if (
    typeof fields.name !== 'string' ||
    !fields.name.trim() ||
    fields.name.length > 256 ||
    hasControlCharacters(fields.name)
  )
    metadata(
      fields.name === undefined
        ? 'No name field. Claude Code and the Grok Build CLI use the folder name; Codex, Grok Build and the Agent Skills format require name.'
        : 'Invalid name (not text, empty, too long, or containing control or invisible characters). The folder name is used for this comparison.',
    )
  else {
    name = fields.name.trim()
    if (/[<>\p{Co}\p{Cn}]|[^\S ]| {2}/u.test(name) || name !== fields.name)
      metadata(
        'Claude Code refuses names containing < or >, private-use characters, or spacing other than single spaces between words.',
      )
    if ([...name].length > 64)
      portability(
        `Name is ${[...name].length} characters; the Agent Skills format allows 64.`,
      )
    if (!specName.test(name))
      portability(
        'Name uses characters other than lowercase letters, numbers and single inner hyphens. The Agent Skills format and Grok Build require that form.',
      )
    if (name !== folder)
      metadata(
        `Declared name "${name}" differs from folder "${folder}". The Agent Skills format and Grok Build expect them to match; naming and discovery can vary between tools.`,
      )
  }

  const description = fields.description
  if (typeof description !== 'string' || !description.trim())
    metadata(
      'Missing description. Codex, Grok Build and the Agent Skills format require one; Claude Code falls back to the first line of the body and the Grok Build CLI to its first paragraph.',
    )
  else {
    if (description.length > 1024)
      portability(
        `Description is ${description.length.toLocaleString('en-US')} characters; the Agent Skills format allows 1,024.`,
      )
    const combined =
      description.length +
      (typeof fields.when_to_use === 'string' ? fields.when_to_use.length : 0)
    if (combined > 1536)
      portability(
        'Claude Code truncates description and when_to_use beyond 1,536 characters in its skill listing.',
      )
  }

  if ('license' in fields && typeof fields.license !== 'string')
    portability('license should be text (Agent Skills format).')
  if (
    'compatibility' in fields &&
    (typeof fields.compatibility !== 'string' ||
      !fields.compatibility.trim() ||
      fields.compatibility.length > 500)
  )
    portability(
      'compatibility should be text of 1–500 characters (Agent Skills format).',
    )
  if ('metadata' in fields) {
    if (!isMapping(fields.metadata))
      portability(
        'metadata should be a map. Claude Code drops a value that isn’t a map.',
      )
    else if (
      Object.values(fields.metadata).some((item) => typeof item !== 'string')
    )
      portability(
        'metadata values should be text; the Agent Skills format defines a map of strings.',
      )
  }
  if ('allowed-tools' in fields && !isStringList(fields['allowed-tools']))
    portability(
      'allowed-tools should be a space-separated string (Agent Skills format) or a YAML list (Claude Code).',
    )
  for (const key of ['paths', 'globs'])
    if (key in fields) {
      flags.pathScoped = true
      if (key === 'paths') flags.pathsField = true
      if (!isStringList(fields[key]))
        portability(
          `${key} should be a comma-separated string or a list of patterns.`,
        )
    }
  for (const key of ['disable-model-invocation', 'user-invocable']) {
    if (!(key in fields)) continue
    const field = fields[key]
    const text = typeof field === 'number' ? String(field) : field
    const enabled =
      field === true ||
      (typeof text === 'string' && /^(?:yes|on|1)$/i.test(text))
    const disabled =
      field === false ||
      (typeof text === 'string' && /^(?:no|off|0)$/i.test(text))
    if (key === 'disable-model-invocation') flags.manualOnly = enabled
    else {
      flags.hiddenFromMenu = disabled
      flags.userInvocableNotTrue = field !== true
    }
    if (typeof field === 'boolean') continue
    portability(
      typeof text === 'string' && claudeBooleans.test(text)
        ? `${key} uses “${text}”. Claude Code accepts it from v2.1.218; other tools document true or false.`
        : `${key} should be true or false.`,
    )
  }
  if (
    'color' in fields &&
    (typeof fields.color !== 'string' ||
      !grokBuildColors.includes(fields.color))
  )
    portability(
      `Grok Build accepts these color values: ${grokBuildColors.join(', ')}.`,
    )
  return result(problems, fields, name)
}

/** Quotes `key: a: b` and invalid flow-like values, line by line, as Codex does before giving up on YAML. */
function repairCodexScalars(frontmatter: string): string | null {
  let changed = false
  let blockIndent: number | null = null
  const lines: string[] = []
  for (const line of frontmatter.split('\n')) {
    const indent = /^ */.exec(line)?.[0].length ?? 0
    if (blockIndent !== null) {
      if (!line.trim() || indent > blockIndent) {
        lines.push(line)
        continue
      }
      blockIndent = null
    }
    const colon = line.indexOf(':')
    const key = line.slice(0, colon)
    const value = line.slice(colon + 1)
    if (colon < 0 || !key.trim() || /^\S/.test(value)) {
      lines.push(line)
      continue
    }
    const start = value.trimStart()
    const leading = value.slice(0, value.length - start.length)
    const hash = /(?:^|\s)#/.exec(start)
    const end = hash
      ? start.slice(0, hash.index + hash[0].length - 1).trimEnd().length
      : start.length
    const scalar = start.slice(0, end).trimEnd()
    const comment = start.slice(end)
    const first = scalar[0]
    if (first === '|' || first === '>') blockIndent = indent
    let flowLike = false
    if (first && '[{@`'.includes(first))
      try {
        parseYaml(scalar)
      } catch {
        flowLike = true
      }
    if (
      !first ||
      '|>\'"'.includes(first) ||
      (!/:\s/.test(scalar) && !flowLike)
    ) {
      lines.push(line)
      continue
    }
    lines.push(`${key}:${leading}'${scalar.replaceAll("'", "''")}'${comment}`)
    changed = true
  }
  return changed ? lines.join('\n') : null
}

function codexText(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  if (['string', 'number', 'boolean'].includes(typeof value))
    return String(value).split(/\s+/).filter(Boolean).join(' ')
  return null
}

/** Whether Codex loads this SKILL.md, following codex-rs/skills/src/parser.rs at rust-v0.172.0. */
export function codexReading(content: string, folder: string): CodexReading {
  const skipped = (reason: string): CodexReading => ({
    status: 'skipped',
    reason,
  })
  const lines = content.split('\n').map((line) => line.replace(/\r$/, ''))
  const close = lines.findIndex(
    (line, index) => index > 0 && line.trim() === '---',
  )
  if (content.startsWith('\uFEFF') || lines[0]?.trim() !== '---' || close < 2)
    return skipped('no frontmatter block between --- lines')
  const frontmatter = lines.slice(1, close).join('\n')
  let value: unknown
  try {
    value = parseYaml(frontmatter)
  } catch {
    const repaired = repairCodexScalars(frontmatter)
    try {
      value = repaired === null ? undefined : parseYaml(repaired)
    } catch {}
    if (value === undefined) return skipped('frontmatter YAML doesn’t parse')
  }
  const fields = isMapping(value) ? value : value == null ? {} : null
  const name = fields && codexText(fields.name)
  const description = fields && codexText(fields.description)
  if (
    !fields ||
    name === null ||
    description === null ||
    (fields.metadata != null && !isMapping(fields.metadata))
  )
    return skipped('frontmatter YAML doesn’t parse')
  const loadedName = name || folder
  if ([...loadedName].length > 64)
    return skipped('name is longer than 64 characters')
  if (!description) return skipped('no description')
  return { status: 'loaded', name: loadedName }
}

function relativeTarget(raw: string): string | null {
  let value = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw
  value = value.split('#')[0].split('?')[0]
  if (!value || value.length > 1024 || /^[a-z][a-z\d+.-]*:/i.test(value))
    return null
  try {
    value = decodeURIComponent(value)
  } catch {
    return null
  }
  if (
    /^[/~]/.test(value) ||
    /[\\{}$<>%*?|[\]]/.test(value) ||
    hasControlCharacters(value)
  )
    return null
  const normal = posix.normalize(value).replace(/\/+$/, '')
  if (!normal || normal === '.' || normal === '..' || normal.startsWith('../'))
    return null
  return normal
}

/** Removes inline code spans in one linear pass over backtick runs. */
function withoutInlineCode(line: string) {
  let open = 0
  let text = ''
  for (const part of line.split(/(`+)/)) {
    if (part.startsWith('`')) {
      if (!open) open = part.length
      else if (part.length === open) open = 0
    } else if (!open) text += part
  }
  return text
}

const titleLimit = 256

/**
 * CommonMark: a destination ends the link at ")", or after whitespace and a
 * quoted or parenthesized title. Titles are bounded to keep scanning linear.
 */
function closesLink(prose: string, from: number) {
  let cursor = from
  while (prose[cursor] === ' ' || prose[cursor] === '\t') cursor++
  if (prose[cursor] === ')') return true
  const open = prose[cursor]
  if (cursor === from || (open !== '"' && open !== "'" && open !== '('))
    return false
  const close = open === '(' ? ')' : open
  const limit = Math.min(prose.length, cursor + 1 + titleLimit)
  let end = cursor + 1
  while (end < limit && prose[end] !== close) end += prose[end] === '\\' ? 2 : 1
  if (end >= limit) return false
  cursor = end + 1
  while (prose[cursor] === ' ' || prose[cursor] === '\t') cursor++
  return prose[cursor] === ')'
}

/** Link destinations after "](", scanned linearly; a title may follow. */
function linkDestinations(prose: string) {
  const targets: string[] = []
  const firstBracket = prose.indexOf('[')
  let from = 0
  for (;;) {
    const index = prose.indexOf('](', from)
    if (index < 0) return targets
    let cursor = index + 2
    while (prose[cursor] === ' ') cursor++
    let end: number
    if (prose[cursor] === '<') {
      end = prose.indexOf('>', cursor)
      if (end < 0) return targets
      end++
    } else {
      end = cursor
      while (end < prose.length && !/[\s)]/.test(prose[end])) end++
    }
    if (
      firstBracket >= 0 &&
      firstBracket < index &&
      end > cursor &&
      closesLink(prose, end)
    )
      targets.push(prose.slice(cursor, end))
    from = Math.max(end, index + 2)
  }
}

/**
 * Explicit relative Markdown link and image targets inside the skill folder.
 * Code blocks, inline code, prose paths, URLs, absolute paths, variables,
 * globs and paths leaving the folder are ignored.
 */
export function linkedPaths(body: string, limit = 100): string[] {
  const paths = new Set<string>()
  let fence: { marker: string; length: number } | null = null
  for (const line of body.split(/\r?\n/)) {
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (
        opening &&
        opening[0] === fence.marker &&
        opening.length >= fence.length &&
        !line.trim().slice(opening.length).trim()
      )
        fence = null
      continue
    }
    if (opening) {
      fence = { marker: opening[0], length: opening.length }
      continue
    }
    if (/^(?: {4}|\t)/.test(line)) continue
    const prose = withoutInlineCode(line)
    const targets = linkDestinations(prose)
    const definition = /^ {0,3}\[[^\]]+\]:\s*(<[^>\n]*>|\S+)/.exec(prose)?.[1]
    if (definition) targets.push(definition)
    for (const target of targets) {
      const path = relativeTarget(target)
      if (path) paths.add(path)
      if (paths.size >= limit) return [...paths]
    }
  }
  return [...paths]
}

export function openaiPolicy(value: unknown): {
  manualOnly: boolean
  icons: string[]
} {
  if (!isMapping(value)) return { manualOnly: false, icons: [] }
  const policy = isMapping(value.policy) ? value.policy : {}
  const ui = isMapping(value.interface) ? value.interface : {}
  return {
    manualOnly: policy.allow_implicit_invocation === false,
    icons: [ui.icon_small, ui.icon_large]
      .filter((icon): icon is string => typeof icon === 'string')
      .map(relativeTarget)
      .filter((icon): icon is string => icon !== null),
  }
}
