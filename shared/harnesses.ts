import type {
  AuditEntry,
  AuditFinding,
  AuditRoot,
  Harness,
  Visibility,
} from './audit.js'

export const rulesCheckedOn = '2026-10-26'
export const harnessNames: Record<Harness, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
}
export const ruleSources = [
  {
    label: 'Claude Code skills',
    url: 'https://code.claude.com/docs/en/skills',
  },
  {
    label: 'Codex skills',
    url: 'https://learn.chatgpt.com/docs/build-skills',
  },
  { label: 'Cursor skills', url: 'https://cursor.com/docs/skills' },
  {
    label: 'Agent Skills format',
    url: 'https://agentskills.io/specification',
  },
]
export const visibilityLabels: Record<Visibility['state'], string> = {
  expected: 'expected',
  conditional: 'conditional',
  disabled: 'disabled',
  unknown: 'unknown',
  'not-listed': 'not a listed location',
}

type Rule = [Visibility['state'], string]

// Documented locations per tool, checked on rulesCheckedOn against ruleSources.
// Project rules assume the tool starts in, or opens, the chosen project folder.
// "{area}" is the nested folder relative to the project.
const rules: Record<string, Partial<Record<Harness, Rule>>> = {
  'user:agents': {
    codex: ['expected', 'User skills'],
    cursor: ['expected', 'User skills'],
  },
  'user:claude': {
    claude: ['expected', 'Personal skills'],
    cursor: ['expected', 'Compatibility location'],
  },
  'user:codex': {
    codex: ['unknown', 'Not listed in current Codex docs'],
    cursor: ['expected', 'Compatibility location'],
  },
  'user:cursor': { cursor: ['expected', 'User skills'] },
  'project:agents': {
    codex: ['expected', 'Repository skills'],
    cursor: ['expected', 'Project skills'],
  },
  'project:claude': {
    claude: ['expected', 'Project skills'],
    cursor: ['expected', 'Compatibility location'],
  },
  'project:codex': {
    codex: ['unknown', 'Not listed in current Codex docs'],
    cursor: ['expected', 'Compatibility location'],
  },
  'project:cursor': { cursor: ['expected', 'Project skills'] },
  'parent:agents': {
    codex: ['expected', 'Parent folder within the repository'],
  },
  'parent:claude': {
    claude: ['expected', 'Parent folder within the repository'],
  },
  'nested:agents': {
    codex: ['conditional', 'When started in {area} or below'],
    cursor: ['conditional', 'Only for files under {area}'],
  },
  'nested:claude': {
    claude: ['conditional', 'Once Claude works on files in {area}'],
  },
  'nested:cursor': {
    cursor: ['conditional', 'Only for files under {area}'],
  },
  'system:claude': { claude: ['expected', 'Enterprise managed skills'] },
  'system:codex': { codex: ['expected', 'Admin skills'] },
}

export function rootRules(
  root: Pick<AuditRoot, 'scope' | 'location'>,
): Partial<Record<Harness, Rule>> {
  return rules[`${root.scope}:${root.location}`] ?? {}
}

export function visibleTo(entry: AuditEntry, harness: Harness): boolean {
  const state = entry.visibility.find((item) => item.harness === harness)?.state
  return state === 'expected' || state === 'conditional'
}

/** Documented same-name behavior per tool, for copies that tool may discover. */
export function nameResolution(
  finding: AuditFinding,
  entries: AuditEntry[],
): { harness: Harness; note: string }[] {
  const members = entries.filter((entry) => finding.entryIds.includes(entry.id))
  const notes: { harness: Harness; note: string }[] = []
  for (const harness of ['claude', 'codex', 'cursor'] as const) {
    const folders = new Set(
      members
        .filter((entry) => visibleTo(entry, harness))
        .map((entry) => entry.folder),
    )
    if (folders.size < 2) continue
    notes.push({
      harness,
      note:
        harness === 'codex'
          ? `${folders.size} copies may be listed. Codex documents that it doesn’t merge skills sharing a name; both can appear in skill selectors.`
          : harness === 'claude'
            ? `${folders.size} copies may be found. Claude Code documents enterprise over personal over project for the same folder name, local skills over synced ones, and loads nested skills alongside root ones. Check /skills in the session you use.`
            : `${folders.size} copies may be found. Cursor’s documentation doesn’t say which one is used.`,
    })
  }
  return notes
}
