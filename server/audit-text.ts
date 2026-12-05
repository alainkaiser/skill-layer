import { sep } from 'node:path'
import {
  type AuditEntry,
  type AuditFinding,
  type AuditReport,
  harnesses,
} from '../shared/audit.js'
import {
  auditSummary,
  discoveryCounts,
  isSkillCheck,
} from '../shared/audit-summary.js'
import { findingTitles } from '../shared/fix-prompt.js'
import { harnessNames, nameResolution, visibleTo } from '../shared/harnesses.js'

const reviewKinds = [
  'conflict',
  'claude-precedence',
] as const satisfies readonly AuditFinding['kind'][]

/** Scanned names and paths are data; control characters must not reach the terminal. */
function safe(text: string) {
  return Array.from(text, (character) => {
    const code = character.codePointAt(0) ?? 0
    return code < 32 || (code >= 127 && code <= 159)
      ? `\\x${code.toString(16).padStart(2, '0')}`
      : character
  }).join('')
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}

type Style = (format: 'bold' | 'dim' | 'yellow', text: string) => string

export function formatAuditReport(
  report: AuditReport,
  { home, style = (_, text) => text }: { home: string; style?: Style },
): string {
  const tilde = (path: string) =>
    safe(
      path === home || path.startsWith(`${home}${sep}`)
        ? `~${path.slice(home.length)}`
        : path,
    )
  const byId = new Map(report.entries.map((item) => [item.id, item]))
  const members = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  const readers = (item: AuditEntry) =>
    harnesses
      .filter((harness) => visibleTo(item, harness))
      .map((harness) => harnessNames[harness])
      .join(', ') || 'no documented tool'
  const summary = auditSummary(report)
  const lines = [
    `${style('bold', 'Skill Layer audit')} · ${summary.clean ? summary.headline : style('yellow', summary.headline)}`,
    style(
      'dim',
      `${plural(report.entries.length, 'skill location')} · ${report.projectPath ? `user folders and ${tilde(report.projectPath)}` : 'user folders only'}`,
    ),
    '',
  ]
  const width = Math.max(
    ...Object.values(harnessNames).map((name) => name.length),
  )
  for (const { harness, skills, counts } of discoveryCounts(report)) {
    const locations = counts.reduce((sum, { count }) => sum + count, 0)
    lines.push(
      `  ${harnessNames[harness].padEnd(width)}  ${
        locations
          ? `${plural(skills, 'skill')} expected · ${counts.map(({ state, count }) => `${count} ${state}`).join(' · ')} ${locations === 1 ? 'location' : 'locations'}`
          : 'no locations found'
      }`,
    )
  }
  for (const kind of reviewKinds) {
    const findings = report.findings.filter((item) => item.kind === kind)
    if (!findings.length) continue
    lines.push('', style('bold', `${findingTitles[kind]} (${findings.length})`))
    for (const finding of findings) {
      lines.push(`  ${safe(finding.name)}`)
      for (const item of members(finding.entryIds))
        lines.push(
          `    ${tilde(item.path)}`,
          style('dim', `      read by ${readers(item)}`),
        )
      if (kind === 'conflict')
        for (const { harness, note } of nameResolution(finding, report.entries))
          lines.push(`    ${harnessNames[harness]}: ${safe(note)}`)
    }
  }
  const checks = new Map<string, string[]>()
  for (const issue of report.issues)
    if (issue.entryId !== null && isSkillCheck(issue))
      checks.set(issue.entryId, [
        ...(checks.get(issue.entryId) ?? []),
        issue.message,
      ])
  if (checks.size) {
    lines.push('', style('bold', `Skill checks (${checks.size})`))
    for (const [id, messages] of checks)
      for (const item of members([id])) {
        lines.push(`  ${safe(item.name)}  ${style('dim', tilde(item.path))}`)
        for (const message of messages) lines.push(`    ${safe(message)}`)
      }
  }
  const problems = report.issues.filter((issue) => !isSkillCheck(issue))
  if (problems.length) {
    lines.push('', style('bold', `Scan problems (${problems.length})`))
    for (const issue of problems)
      lines.push(
        `  ${safe(issue.message)}`,
        style('dim', `    ${tilde(issue.path)}`),
      )
  }
  if (summary.partial)
    lines.push(
      '',
      ...(report.nestedSearch.status === 'partial'
        ? [safe(report.nestedSearch.message)]
        : []),
      'Some locations could not be fully checked; this report is incomplete.',
    )
  const count = (kind: AuditFinding['kind']) =>
    report.findings.filter((item) => item.kind === kind).length
  const names = new Set(report.entries.map((item) => item.name.toLowerCase()))
  lines.push(
    '',
    `Also found: ${plural(count('matching'), 'matching definition')}, ${plural(count('shared'), 'shared file')}, ${plural(names.size, 'skill name')}.`,
    style(
      'dim',
      'Expected discovery follows tool documentation, not what a running session loaded.',
    ),
    style(
      'dim',
      'Run skill-layer to compare copies and copy fix prompts, or add --json for an agent.',
    ),
  )
  return `${lines.join('\n')}\n`
}
