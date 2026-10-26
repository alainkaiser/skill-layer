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
  'limit',
  'cycle',
  'unsafe-file',
] as const
export type AuditRoot = {
  id: string
  path: string
  label: string
  scope: 'user' | 'project'
  location: 'agents' | 'claude' | 'codex' | 'cursor'
  status: 'scanned' | 'missing' | 'partial'
}
export type AuditEntry = {
  id: string
  rootId: string
  name: string
  directoryName: string
  path: string
  target: string
  contentGroup: string
}
export type AuditFinding = {
  kind: (typeof auditKinds)[number]
  name: string
  entryIds: string[]
}
export type AuditIssue = {
  kind: (typeof issueKinds)[number]
  rootId: string
  path: string
  message: string
}
export type AuditReport = {
  scannedAt: string
  projectPath: string | null
  roots: AuditRoot[]
  entries: AuditEntry[]
  findings: AuditFinding[]
  issues: AuditIssue[]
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
function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 10_000)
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

export function parseAuditReport(value: unknown): AuditReport {
  const input = record(value)
  const roots = list(input.roots).map((value): AuditRoot => {
    const root = record(value)
    return {
      id: text(root.id),
      path: text(root.path),
      label: text(root.label),
      scope: choice(root.scope, ['user', 'project']),
      location: choice(root.location, ['agents', 'claude', 'codex', 'cursor']),
      status: choice(root.status, ['scanned', 'missing', 'partial']),
    }
  })
  const rootIds = new Set(roots.map((root) => root.id))
  const entries = list(input.entries).map((value): AuditEntry => {
    const entry = record(value)
    const rootId = text(entry.rootId)
    if (!rootIds.has(rootId)) throw new Error('Unknown audit location.')
    return {
      id: text(entry.id),
      rootId,
      name: text(entry.name),
      directoryName: text(entry.directoryName),
      path: text(entry.path),
      target: text(entry.target),
      contentGroup: text(entry.contentGroup),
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
    return {
      kind: choice(issue.kind, issueKinds),
      rootId,
      path: text(issue.path),
      message: text(issue.message),
    }
  })
  if (rootIds.size !== roots.length || entryIds.size !== entries.length)
    throw new Error('Duplicate audit identifiers.')
  return {
    scannedAt: text(input.scannedAt),
    projectPath: input.projectPath === null ? null : text(input.projectPath),
    roots,
    entries,
    findings,
    issues,
  }
}
