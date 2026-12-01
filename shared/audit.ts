export const auditKinds = [
  'shared',
  'matching',
  'conflict',
  'claude-precedence',
] as const
export const issueKinds = [
  'broken-link',
  'unreadable',
  'metadata',
  'portability',
  'missing-resource',
  'limit',
  'cycle',
  'unsafe-file',
] as const
export const skillCheckKinds = [
  'metadata',
  'portability',
  'missing-resource',
] as const
export const harnesses = [
  'claude',
  'codex',
  'grok-build',
  'grok-build-cli',
] as const
export const visibilityStates = [
  'expected',
  'conditional',
  'disabled',
  'unknown',
  'not-listed',
] as const
export const rootScopes = [
  'user',
  'project',
  'parent',
  'nested',
  'system',
] as const
export const rootLocations = [
  'agents',
  'claude',
  'codex',
  'cursor',
  'grok',
] as const
export type Harness = (typeof harnesses)[number]
export type AuditRoot = {
  id: string
  path: string
  label: string
  scope: (typeof rootScopes)[number]
  location: (typeof rootLocations)[number]
  status: 'scanned' | 'missing' | 'partial'
}
export type Visibility = {
  harness: Harness
  state: (typeof visibilityStates)[number]
  reason: string
  note: string
}
export type AuditEntry = {
  id: string
  rootId: string
  name: string
  directoryName: string
  path: string
  target: string
  folder: string
  contentGroup: string
  synced: boolean
  visibility: Visibility[]
}
export type AuditFinding = {
  kind: (typeof auditKinds)[number]
  name: string
  entryIds: string[]
}
export type AuditIssue = {
  kind: (typeof issueKinds)[number]
  rootId: string
  entryId: string | null
  path: string
  message: string
}
export type SettingsSource = {
  harness: Harness
  path: string
  status: 'read' | 'missing' | 'partial' | 'unreadable'
  message: string
}
export type AuditReport = {
  id: string
  scannedAt: string
  projectPath: string | null
  repositoryRoot: string | null
  roots: AuditRoot[]
  entries: AuditEntry[]
  findings: AuditFinding[]
  issues: AuditIssue[]
  settings: SettingsSource[]
  nestedSearch: {
    status: 'complete' | 'partial' | 'not-run'
    message: string
  }
}

export const compareAreas = [
  'definition',
  'scripts',
  'references',
  'assets',
  'other',
] as const
export type CompareState = {
  type: 'file' | 'link' | 'special' | 'unread'
  variant: string
  bytes: number | null
  lines: number | null
  digest: string
  linkTarget: string
  reason: string
}
export type CompareFile = {
  path: string
  area: (typeof compareAreas)[number]
  states: (CompareState | null)[]
}
export type CompareCopy = {
  entryId: string
  label: string
  folder: string
  target: string
  status: 'complete' | 'partial' | 'unreadable'
  files: number
  bytes: number
  packageGroup: string
  sameFolderAs: string
  notes: string[]
}
export type CompareResult = {
  reportId: string
  name: string
  copies: CompareCopy[]
  differences: CompareFile[]
  identicalFiles: number
  definitionFields: string[]
  definitionBody: 'same' | 'different' | 'unknown'
  notes: string[]
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('The local server returned an invalid audit report.')
  return Object.fromEntries(Object.entries(value))
}
function text(value: unknown): string {
  if (typeof value !== 'string' || value.length > 8192)
    throw new Error('The local server returned invalid audit text.')
  return value
}
function list(value: unknown, max = 10_000): unknown[] {
  if (!Array.isArray(value) || value.length > max)
    throw new Error('The local server returned an invalid audit list.')
  return value
}
function choice<const T extends readonly string[]>(
  value: unknown,
  choices: T,
): T[number] {
  for (const item of choices) if (value === item) return item
  throw new Error('The local server returned an unknown audit value.')
}
function count(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new Error('The local server returned an invalid audit number.')
  return value as number
}
function optionalCount(value: unknown): number | null {
  return value === null ? null : count(value)
}

export function parseAuditReport(value: unknown): AuditReport {
  const input = record(value)
  const roots = list(input.roots).map((value): AuditRoot => {
    const root = record(value)
    return {
      id: text(root.id),
      path: text(root.path),
      label: text(root.label),
      scope: choice(root.scope, rootScopes),
      location: choice(root.location, rootLocations),
      status: choice(root.status, ['scanned', 'missing', 'partial']),
    }
  })
  const rootIds = new Set(roots.map((root) => root.id))
  const entries = list(input.entries).map((value): AuditEntry => {
    const entry = record(value)
    const rootId = text(entry.rootId)
    if (!rootIds.has(rootId)) throw new Error('Unknown audit location.')
    const visibility = list(entry.visibility).map((value): Visibility => {
      const item = record(value)
      return {
        harness: choice(item.harness, harnesses),
        state: choice(item.state, visibilityStates),
        reason: text(item.reason),
        note: text(item.note),
      }
    })
    if (
      visibility.length !== harnesses.length ||
      visibility.some((item, index) => item.harness !== harnesses[index])
    )
      throw new Error('Invalid audit discovery details.')
    if (typeof entry.synced !== 'boolean')
      throw new Error('Invalid audit location details.')
    return {
      id: text(entry.id),
      rootId,
      name: text(entry.name),
      directoryName: text(entry.directoryName),
      path: text(entry.path),
      target: text(entry.target),
      folder: text(entry.folder),
      contentGroup: text(entry.contentGroup),
      synced: entry.synced,
      visibility,
    }
  })
  const entryIds = new Set(entries.map((entry) => entry.id))
  const findings = list(input.findings).map((value): AuditFinding => {
    const finding = record(value)
    const ids = list(finding.entryIds).map(text)
    if (ids.length < 2 || ids.some((id) => !entryIds.has(id)))
      throw new Error('Invalid audit finding references.')
    return {
      kind: choice(finding.kind, auditKinds),
      name: text(finding.name),
      entryIds: ids,
    }
  })
  const issues = list(input.issues).map((value): AuditIssue => {
    const issue = record(value)
    const rootId = text(issue.rootId)
    if (!rootIds.has(rootId)) throw new Error('Unknown audit issue location.')
    const entryId = issue.entryId === null ? null : text(issue.entryId)
    if (entryId !== null && !entryIds.has(entryId))
      throw new Error('Unknown audit issue skill.')
    return {
      kind: choice(issue.kind, issueKinds),
      rootId,
      entryId,
      path: text(issue.path),
      message: text(issue.message),
    }
  })
  const settings = list(input.settings, 32).map((value): SettingsSource => {
    const source = record(value)
    return {
      harness: choice(source.harness, harnesses),
      path: text(source.path),
      status: choice(source.status, [
        'read',
        'missing',
        'partial',
        'unreadable',
      ]),
      message: text(source.message),
    }
  })
  if (rootIds.size !== roots.length || entryIds.size !== entries.length)
    throw new Error('Duplicate audit identifiers.')
  return {
    id: text(input.id),
    scannedAt: text(input.scannedAt),
    projectPath: input.projectPath === null ? null : text(input.projectPath),
    repositoryRoot:
      input.repositoryRoot === null ? null : text(input.repositoryRoot),
    roots,
    entries,
    findings,
    issues,
    settings,
    nestedSearch: {
      status: choice(record(input.nestedSearch).status, [
        'complete',
        'partial',
        'not-run',
      ]),
      message: text(record(input.nestedSearch).message),
    },
  }
}

export function parseCompareResult(value: unknown): CompareResult {
  const input = record(value)
  const copies = list(input.copies, 16).map((value): CompareCopy => {
    const copy = record(value)
    return {
      entryId: text(copy.entryId),
      label: text(copy.label),
      folder: text(copy.folder),
      target: text(copy.target),
      status: choice(copy.status, ['complete', 'partial', 'unreadable']),
      files: count(copy.files),
      bytes: count(copy.bytes),
      packageGroup: text(copy.packageGroup),
      sameFolderAs: text(copy.sameFolderAs),
      notes: list(copy.notes, 32).map(text),
    }
  })
  if (copies.length < 2) throw new Error('Invalid comparison.')
  const differences = list(input.differences).map((value): CompareFile => {
    const file = record(value)
    const states = list(file.states, 16).map((value): CompareState | null => {
      if (value === null) return null
      const state = record(value)
      return {
        type: choice(state.type, ['file', 'link', 'special', 'unread']),
        variant: text(state.variant),
        bytes: optionalCount(state.bytes),
        lines: optionalCount(state.lines),
        digest: text(state.digest),
        linkTarget: text(state.linkTarget),
        reason: text(state.reason),
      }
    })
    if (states.length !== copies.length)
      throw new Error('Invalid comparison row.')
    return {
      path: text(file.path),
      area: choice(file.area, compareAreas),
      states,
    }
  })
  return {
    reportId: text(input.reportId),
    name: text(input.name),
    copies,
    differences,
    identicalFiles: count(input.identicalFiles),
    definitionFields: list(input.definitionFields, 64).map(text),
    definitionBody: choice(input.definitionBody, [
      'same',
      'different',
      'unknown',
    ]),
    notes: list(input.notes, 16).map(text),
  }
}
