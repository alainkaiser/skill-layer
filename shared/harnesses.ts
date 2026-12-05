import {
  type AuditEntry,
  type AuditFinding,
  type AuditRoot,
  type Harness,
  harnesses,
  type Visibility,
} from './audit.js'

export const rulesCheckedOn = '2026-12-01'
export const harnessNames: Record<Harness, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  'grok-build': 'Grok Build',
  'grok-build-cli': 'Grok Build CLI',
}
export const harnessAbbreviations: Record<Harness, string> = {
  claude: 'Cl',
  codex: 'Co',
  'grok-build': 'GB',
  'grok-build-cli': 'CLI',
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
  {
    label: 'Grok Build skills',
    url: 'https://docs.grok.com/build/agents-window/skills',
  },
  {
    label: 'Grok Build CLI skills',
    url: 'https://docs.grok.com/build/features/skills-plugins-marketplaces',
  },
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
  'not-listed': 'not a documented location',
}

type Rule = [Visibility['state'], string]

// Documented locations per tool, checked on rulesCheckedOn against ruleSources.
// Codex folders also follow what Codex 0.172.0 lists, which reads .codex/skills too.
// Project rules assume the tool starts in, or opens, the chosen project folder.
// "{area}" is the nested folder relative to the project.
const rules: Record<string, Partial<Record<Harness, Rule>>> = {
  'user:agents': {
    codex: ['expected', 'User skills'],
    'grok-build': ['expected', 'User skills'],
    'grok-build-cli': ['expected', 'User skills'],
  },
  'user:claude': {
    claude: ['expected', 'Personal skills'],
    'grok-build': ['expected', 'Compatibility location'],
    'grok-build-cli': ['expected', 'Reads Claude Code skills'],
  },
  'user:codex': {
    codex: ['expected', 'Older user folder Codex still reads'],
    'grok-build': ['expected', 'Compatibility location'],
  },
  'user:cursor': { 'grok-build': ['expected', 'User skills'] },
  'user:grok': { 'grok-build-cli': ['expected', 'User skills'] },
  'project:agents': {
    codex: ['expected', 'Repository skills'],
    'grok-build': ['expected', 'Project skills'],
  },
  'project:claude': {
    claude: ['expected', 'Project skills'],
    'grok-build': ['expected', 'Compatibility location'],
    'grok-build-cli': ['expected', 'Reads Claude Code skills'],
  },
  'project:codex': {
    codex: ['expected', 'Older repository folder Codex still reads'],
    'grok-build': ['expected', 'Compatibility location'],
  },
  'project:cursor': { 'grok-build': ['expected', 'Project skills'] },
  'project:grok': { 'grok-build-cli': ['expected', 'Project skills'] },
  'parent:agents': {
    codex: ['expected', 'Parent folder within the repository'],
  },
  'parent:claude': {
    claude: ['expected', 'Parent folder within the repository'],
  },
  'parent:grok': {
    'grok-build-cli': ['expected', 'Parent folder within the repository'],
  },
  'nested:agents': {
    codex: ['conditional', 'When started in {area} or below'],
    'grok-build': ['conditional', 'Only for files under {area}'],
  },
  'nested:claude': {
    claude: ['conditional', 'Once Claude works on files in {area}'],
  },
  'nested:cursor': {
    'grok-build': ['conditional', 'Only for files under {area}'],
  },
  'nested:grok': {
    'grok-build-cli': ['conditional', 'When started in {area} or below'],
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

const sameName: Record<Harness, (copies: number) => string> = {
  claude: (copies) =>
    `${copies} copies may be found. Claude Code documents enterprise over personal over project for the same folder name, local skills over synced ones, and loads nested skills alongside root ones. Check /skills in the session you use.`,
  codex: (copies) =>
    `${copies} copies may be listed. Codex documents that it doesn’t merge skills sharing a name; both can appear in skill selectors.`,
  'grok-build': (copies) =>
    `${copies} copies may be found. Grok Build’s documentation doesn’t say which one is used.`,
  'grok-build-cli': (copies) =>
    `${copies} copies may be found. The Grok Build CLI’s documentation doesn’t say which one is used.`,
}

/** Documented same-name behavior per tool, for copies that tool may discover. */
export function nameResolution(
  finding: AuditFinding,
  entries: AuditEntry[],
): { harness: Harness; note: string }[] {
  const members = entries.filter((entry) => finding.entryIds.includes(entry.id))
  return harnesses.flatMap((harness) => {
    const folders = new Set(
      members
        .filter((entry) => visibleTo(entry, harness))
        .map((entry) => entry.folder),
    )
    return folders.size < 2
      ? []
      : [{ harness, note: sameName[harness](folders.size) }]
  })
}
