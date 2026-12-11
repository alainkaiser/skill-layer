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

/**
 * Scanned names and paths are data: control characters must not reach the
 * terminal, and bidirectional controls and line separators must not reorder
 * or split what it shows.
 */
function safe(text: string) {
  return text.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, (character) => {
    const code = character.codePointAt(0) ?? 0
    return code < 256
      ? `\\x${code.toString(16).padStart(2, '0')}`
      : `\\u${code.toString(16).padStart(4, '0')}`
  })
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}

type Style = (format: 'bold' | 'dim' | 'yellow', text: string) => string

/** Breaks prose at word boundaries so continuation lines keep the indent. */
function wrap(text: string, indent: number, columns?: number) {
  const pad = ' '.repeat(indent)
  if (!columns || columns - indent < 30) return `${pad}${text}`
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && indent + line.length + 1 + word.length > columns) {
      lines.push(`${pad}${line}`)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  lines.push(`${pad}${line}`)
  return lines.join('\n')
}

export function formatAuditReport(
  report: AuditReport,
  {
    home,
    style = (_, text) => text,
    columns,
  }: { home: string; style?: Style; columns?: number },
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
  if (summary.partial)
    lines.push(
      ...[
        ...(report.nestedSearch.status === 'partial'
          ? [safe(report.nestedSearch.message)]
          : []),
        'Some locations could not be fully checked; this report is incomplete.',
      ].map((text) => style('yellow', wrap(text, 0, columns))),
      '',
    )
  const width = Math.max(
    ...Object.values(harnessNames).map((name) => name.length),
  )
  for (const { harness, skills, counts } of discoveryCounts(report)) {
    const locations = counts.reduce((sum, { count }) => sum + count, 0)
    lines.push(
      `  ${harnessNames[harness].padEnd(width)}  ${
        locations
          ? `${plural(skills, 'skill')} · ${counts.map(({ state, count }) => `${count} ${state}`).join(', ')} ${locations === 1 ? 'location' : 'locations'}`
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
          lines.push(
            wrap(`${harnessNames[harness]}: ${safe(note)}`, 4, columns),
          )
      else
        lines.push(
          wrap(
            `Claude Code is expected to run the first copy as /${safe(finding.name)}. Check /skills in the session you use.`,
            4,
            columns,
          ),
        )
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
        for (const message of messages)
          lines.push(wrap(safe(message), 4, columns))
      }
  }
  const problems = report.issues.filter((issue) => !isSkillCheck(issue))
  if (problems.length) {
    lines.push('', style('bold', `Scan problems (${problems.length})`))
    for (const issue of problems)
      lines.push(
        wrap(safe(issue.message), 2, columns),
        style('dim', `    ${tilde(issue.path)}`),
      )
  }
  const count = (kind: AuditFinding['kind']) =>
    report.findings.filter((item) => item.kind === kind).length
  const names = new Set(report.entries.map((item) => item.name.toLowerCase()))
  lines.push('')
  if (report.entries.length)
    lines.push(
      wrap(
        `Also found: ${plural(count('matching'), 'skill')} with identical copies, ${plural(count('shared'), 'skill')} sharing one folder between tools, ${plural(names.size, 'skill name')}.`,
        0,
        columns,
      ),
    )
  lines.push(
    style(
      'dim',
      wrap(
        'Expected discovery follows tool documentation, not what a running session loaded.',
        0,
        columns,
      ),
    ),
  )
  if (report.findings.some((finding) => finding.kind !== 'shared'))
    lines.push(
      style(
        'dim',
        wrap(
          'Run npx skill-layer to compare copies and copy fix prompts, or add --json for an agent.',
          0,
          columns,
        ),
      ),
    )
  return `${lines.join('\n')}\n`
}
