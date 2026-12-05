import { realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import {
  type AuditRoot,
  type Harness,
  harnesses,
  type SettingsSource,
  type Visibility,
} from '../shared/audit.js'
import { rootRules } from '../shared/harnesses.js'
import { hasCode } from './errors.js'
import { inspectFile, readInspected } from './files.js'
import type { CodexReading, SkillFlags } from './skill-metadata.js'

const MAX_SETTINGS_BYTES = 1_048_576

async function readSettingsFile(path: string, signal?: AbortSignal) {
  try {
    const file = await inspectFile(path)
    if (!file) return { status: 'unreadable' as const, text: '' }
    if (file.size > MAX_SETTINGS_BYTES)
      return { status: 'unreadable' as const, text: '' }
    const bytes = await readInspected(file, MAX_SETTINGS_BYTES, signal)
    return {
      status: 'read' as const,
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    }
  } catch (error) {
    signal?.throwIfAborted()
    return {
      status:
        hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')
          ? ('missing' as const)
          : ('unreadable' as const),
      text: '',
    }
  }
}

class CodexConfigError extends Error {}

function tomlString(value: string): string | null {
  const literal = /^'([^'\n]*)'\s*(?:#.*)?$/.exec(value)
  if (literal) return literal[1]
  const basic = /^"((?:[^"\\\n]|\\.)*)"\s*(?:#.*)?$/.exec(value)
  if (!basic) return null
  return basic[1].replace(
    /\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/g,
    (_match, short: string, long: string, other: string) => {
      const code = Number.parseInt(short ?? long, 16)
      const escaped =
        short || long
          ? code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
            ? String.fromCodePoint(code)
            : undefined
          : {
              b: '\b',
              t: '\t',
              n: '\n',
              f: '\f',
              r: '\r',
              '"': '"',
              '\\': '\\',
            }[other]
      if (escaped === undefined)
        throw new CodexConfigError(
          'a [[skills.config]] value has an invalid escape sequence.',
        )
      return escaped
    },
  )
}

type CodexRule = {
  selector: 'name' | 'path'
  value: string
  enabled: boolean
}

/** Reads the documented [[skills.config]] form only; anything else is reported as not interpreted. */
function codexSkillRules(source: string): {
  rules: CodexRule[]
  ignored: number
  unsupported: boolean
} {
  const rules: CodexRule[] = []
  let ignored = 0
  let unsupported = false
  let table = ''
  let entry: { path?: string; name?: string; enabled?: boolean } | null = null
  const finish = () => {
    if (!entry) return
    const { path, name, enabled } = entry
    entry = null
    if (enabled === undefined)
      throw new CodexConfigError(
        'a [[skills.config]] entry needs enabled = true or false.',
      )
    if (path !== undefined && name === undefined) {
      if (isAbsolute(path))
        rules.push({ selector: 'path', value: path, enabled })
      else unsupported = true
    } else if (name?.trim() && path === undefined)
      rules.push({ selector: 'name', value: name.trim(), enabled })
    else ignored++
  }
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      finish()
      if (/^\[\[\s*skills\s*\.\s*config\s*\]\]\s*(?:#.*)?$/.test(line)) {
        table = 'skills.config'
        entry = {}
      } else {
        table = /^\[\s*([^\]]*?)\s*\]/.exec(line)?.[1] ?? ''
        if (/^skills\s*\.\s*config$/.test(table)) unsupported = true
      }
      continue
    }
    const match = /^([A-Za-z\d_.-]+)\s*=\s*(.+)$/.exec(line)
    if (!entry) {
      if (
        match &&
        ((table === '' && /^skills(?:$|\.config$)/.test(match[1])) ||
          (table === 'skills' && match[1] === 'config'))
      )
        unsupported = true
      continue
    }
    if (!match) {
      unsupported = true
      continue
    }
    const [, key, value] = match
    if (key === 'path' || key === 'name') {
      const text = tomlString(value)
      if (text === null) unsupported = true
      else entry[key] = text
    } else if (key === 'enabled') {
      const flag = /^(true|false)\s*(?:#.*)?$/.exec(value)?.[1]
      if (!flag)
        throw new CodexConfigError(
          'a [[skills.config]] entry needs enabled = true or false.',
        )
      entry.enabled = flag === 'true'
    }
  }
  finish()
  return { rules, ignored, unsupported }
}

function codexSettingsSummary(rules: CodexRule[], ignored: number) {
  const count = `${rules.length} skill ${rules.length === 1 ? 'rule' : 'rules'}`
  return ignored
    ? `${count}; Codex ignores ${ignored} ${ignored === 1 ? 'entry that doesn’t' : 'entries that don’t'} set exactly one of name or path`
    : count
}

type ClaudeSettings = {
  file: string
  overrides: Map<string, string> | null
  deny: { all: string | null; names: Map<string, string> }
}

const overrideValues = ['on', 'name-only', 'user-invocable-only', 'off']

function claudeSettings(
  file: string,
  text: string,
): { settings: ClaudeSettings; partial: boolean } | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const settings: ClaudeSettings = {
    file,
    overrides: null,
    deny: { all: null, names: new Map() },
  }
  let partial = false
  if ('skillOverrides' in value) {
    const overrides = value.skillOverrides
    settings.overrides = new Map()
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
      partial = true
    else
      for (const [name, setting] of Object.entries(overrides)) {
        if (typeof setting === 'string' && overrideValues.includes(setting))
          settings.overrides.set(name.toLowerCase(), setting)
        else partial = true
      }
  }
  const permissions =
    'permissions' in value &&
    value.permissions &&
    typeof value.permissions === 'object'
      ? value.permissions
      : null
  const deny =
    permissions && 'deny' in permissions && Array.isArray(permissions.deny)
      ? permissions.deny
      : []
  for (const rule of deny) {
    if (typeof rule !== 'string' || !rule.startsWith('Skill')) continue
    if (rule === 'Skill') {
      settings.deny.all = rule
      continue
    }
    const name = /^Skill\((?:skill:)?([^\s()*]+)(?: \*)?\)$/.exec(rule)?.[1]
    if (name) settings.deny.names.set(name.toLowerCase(), rule)
    else if (rule.startsWith('Skill(')) partial = true
  }
  return { settings, partial }
}

function claudeSummary(settings: ClaudeSettings) {
  const overrides = settings.overrides?.size ?? 0
  const denies = settings.deny.names.size + (settings.deny.all ? 1 : 0)
  return `${overrides} skill ${overrides === 1 ? 'override' : 'overrides'}, ${denies} Skill deny ${denies === 1 ? 'rule' : 'rules'}`
}

export type HarnessSettings = {
  sources: SettingsSource[]
  codex: { loads: true; rules: CodexRule[] } | { loads: false }
  claude: ClaudeSettings[]
}

async function readCodexRules(text: string) {
  try {
    const parsed = codexSkillRules(text)
    return {
      ...parsed,
      // Codex canonicalizes configured paths and compares them with each skill's real path.
      rules: await Promise.all(
        parsed.rules.map(async (rule) =>
          rule.selector === 'path'
            ? {
                ...rule,
                value: await realpath(rule.value).catch(() => rule.value),
              }
            : rule,
        ),
      ),
      error: null,
    }
  } catch (error) {
    if (!(error instanceof CodexConfigError)) throw error
    return { rules: [], ignored: 0, unsupported: false, error: error.message }
  }
}

export async function readHarnessSettings(
  home: string,
  project: string | null,
  signal?: AbortSignal,
): Promise<HarnessSettings> {
  const sources: SettingsSource[] = []
  const codexPath = join(home, '.codex', 'config.toml')
  const codex = await readSettingsFile(codexPath, signal)
  let codexSettings: HarnessSettings['codex'] = { loads: true, rules: [] }
  if (codex.status === 'read') {
    const parsed = await readCodexRules(codex.text)
    codexSettings = parsed.error
      ? { loads: false }
      : { loads: true, rules: parsed.rules }
    sources.push({
      harness: 'codex',
      path: codexPath,
      status: parsed.error
        ? 'unreadable'
        : parsed.unsupported
          ? 'partial'
          : 'read',
      message: parsed.error
        ? `Codex can’t load this file: ${parsed.error}`
        : parsed.unsupported
          ? 'Some skill settings use a form this audit doesn’t interpret.'
          : codexSettingsSummary(parsed.rules, parsed.ignored),
    })
  } else
    sources.push({
      harness: 'codex',
      path: codexPath,
      status: codex.status,
      message: codex.status === 'missing' ? 'Not present' : 'Could not be read',
    })
  const claude: ClaudeSettings[] = []
  // Highest precedence first: project local, shared project, user.
  const files = [
    ...(project
      ? [
          join(project, '.claude', 'settings.local.json'),
          join(project, '.claude', 'settings.json'),
        ]
      : []),
    join(home, '.claude', 'settings.json'),
  ]
  for (const path of files) {
    const file = await readSettingsFile(path, signal)
    const parsed =
      file.status === 'read' ? claudeSettings(path, file.text) : null
    if (parsed) claude.push(parsed.settings)
    sources.push({
      harness: 'claude',
      path,
      status:
        file.status !== 'read'
          ? file.status
          : !parsed
            ? 'unreadable'
            : parsed.partial
              ? 'partial'
              : 'read',
      message:
        file.status === 'missing'
          ? 'Not present'
          : !parsed
            ? 'Could not be read as JSON'
            : parsed.partial
              ? 'Some skill settings use a form this audit doesn’t interpret.'
              : claudeSummary(parsed.settings),
    })
  }
  return { sources, codex: codexSettings, claude }
}

export type SkillContext = {
  root: AuditRoot
  area: string
  depth: number
  directoryName: string
  name: string
  path: string
  target: string
  synced: boolean
  flags: SkillFlags
  codex: CodexReading
  codexManualOnly: boolean
}

function tildePath(path: string, home: string) {
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

type Reading = Omit<Visibility, 'harness'>
type Interpreter = (
  rule: Pick<Reading, 'state' | 'reason'>,
  skill: SkillContext,
  settings: HarnessSettings,
  home: string,
) => Reading

const nestedLayout = 'Nested folder layout isn’t documented'
const codexScanDepth = 6
const manualOnly = 'Manual only (disable-model-invocation)'

const interpreters: Record<Harness, Interpreter> = {
  claude: ({ state, reason }, skill, settings, home) => {
    if (skill.synced) reason = 'Synced from claude.ai'
    else if (skill.depth > 1) {
      state = 'unknown'
      reason = nestedLayout
    } else if (skill.directoryName.toLowerCase() === 'synced')
      return {
        state: 'not-listed',
        reason: 'Claude Code skips skill folders named synced',
        note: '',
      }
    const names = new Set([
      skill.name.toLowerCase(),
      skill.directoryName.toLowerCase(),
    ])
    const notes: string[] = []
    const index = settings.claude.findIndex((file) =>
      [...names].some((name) => file.overrides?.has(name)),
    )
    if (index >= 0) {
      const file = settings.claude[index]
      const value =
        [...names].map((name) => file.overrides?.get(name)).find(Boolean) ?? ''
      const shadowed = settings.claude
        .slice(0, index)
        .some((other) => other.overrides)
      const where = `skillOverrides in ${tildePath(file.file, home)}${shadowed ? '; a higher-precedence settings file also defines skillOverrides' : ''}`
      if (value === 'off') {
        state = 'disabled'
        reason = `Set to off by ${where}`
      } else if (value === 'user-invocable-only')
        notes.push(`Manual only (${where})`)
      else if (value === 'name-only')
        notes.push(`Listed by name only (${where})`)
    }
    const denied = settings.claude.find(
      (file) =>
        file.deny.all || [...names].some((name) => file.deny.names.has(name)),
    )
    if (denied)
      notes.push(
        `Claude’s Skill use is denied by ${denied.deny.all ?? [...names].map((name) => denied.deny.names.get(name)).find(Boolean)} in ${tildePath(denied.file, home)}`,
      )
    if (skill.flags.manualOnly) notes.push(manualOnly)
    if (skill.flags.hiddenFromMenu) notes.push('Hidden from the / menu')
    if (skill.flags.pathScoped) notes.push('Automatic use limited by paths')
    return { state, reason, note: notes.join('; ') }
  },
  codex: ({ state, reason }, skill, settings) => {
    const { codex } = skill
    if (!settings.codex.loads)
      return {
        state: 'disabled',
        reason: 'Codex can’t load ~/.codex/config.toml, so it lists no skills',
        note: '',
      }
    if (codex.status === 'skipped')
      return {
        state: 'disabled',
        reason: `Codex skips it: ${codex.reason}`,
        note: '',
      }
    if (skill.depth > codexScanDepth)
      return {
        state: 'not-listed',
        reason: `Codex looks only ${codexScanDepth} folders deep`,
        note: '',
      }
    const rule = settings.codex.rules.findLast((rule) =>
      rule.selector === 'path'
        ? rule.value === skill.target
        : rule.value === codex.name,
    )
    if (rule?.enabled === false) {
      state = 'disabled'
      reason =
        rule.selector === 'path'
          ? 'enabled = false in ~/.codex/config.toml'
          : `enabled = false for name “${rule.value}” in ~/.codex/config.toml`
    }
    return {
      state,
      reason,
      note: skill.codexManualOnly
        ? 'Explicit use only (agents/openai.yaml)'
        : '',
    }
  },
  'grok-build': ({ state, reason }, skill) => ({
    state,
    reason:
      skill.depth > 1
        ? `${reason}; Grok Build walks skill folders recursively`
        : reason,
    note: [
      skill.flags.manualOnly && manualOnly,
      skill.flags.pathScoped && 'Surfaced only for matching paths',
    ]
      .filter(Boolean)
      .join('; '),
  }),
  'grok-build-cli': ({ state, reason }, skill) => {
    if (skill.depth > 1 && state !== 'unknown') {
      state = 'unknown'
      reason = nestedLayout
    }
    if (skill.flags.userInvocableNotTrue) {
      state = 'disabled'
      reason =
        'user-invocable isn’t true, which hides it from you and the model'
    }
    return {
      state,
      reason,
      note: [
        skill.flags.manualOnly && manualOnly,
        skill.flags.pathsField && 'Hidden until a matching file is touched',
      ]
        .filter(Boolean)
        .join('; '),
    }
  },
}

/** Documented discovery for one copy. It describes expected visibility, never session activity. */
export function interpretSkill(
  skill: SkillContext,
  settings: HarnessSettings,
  home: string,
): Visibility[] {
  const scoped = rootRules(skill.root)
  return harnesses.map((harness): Visibility => {
    const rule = scoped[harness]
    if (!rule)
      return {
        harness,
        state: 'not-listed',
        reason: 'Not a documented location for this tool',
        note: '',
      }
    const [state, reason] = rule
    return {
      harness,
      ...interpreters[harness](
        { state, reason: reason.replace('{area}', () => skill.area) },
        skill,
        settings,
        home,
      ),
    }
  })
}
