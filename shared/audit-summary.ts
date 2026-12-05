import {
  type AuditIssue,
  type AuditReport,
  type Harness,
  harnesses,
  skillCheckKinds,
  type Visibility,
} from './audit.js'
import { visibleTo } from './harnesses.js'

export function isSkillCheck(issue: AuditIssue) {
  return (skillCheckKinds as readonly string[]).includes(issue.kind)
}

export const discoveryStates = [
  'expected',
  'conditional',
  'disabled',
  'unknown',
] as const satisfies readonly Visibility['state'][]

export function discoveryCounts(report: AuditReport) {
  return harnesses.map((harness) => {
    const counts = new Map<Visibility['state'], number>()
    for (const entry of report.entries) {
      const state = entry.visibility.find(
        (item) => item.harness === harness,
      )?.state
      if (state && state !== 'not-listed')
        counts.set(state, (counts.get(state) ?? 0) + 1)
    }
    return {
      harness: harness as Harness,
      skills: new Set(
        report.entries
          .filter((entry) => visibleTo(entry, harness))
          .map((entry) => entry.name.toLowerCase()),
      ).size,
      counts: discoveryStates
        .filter((state) => counts.get(state))
        .map((state) => ({ state, count: counts.get(state) ?? 0 })),
    }
  })
}

export function auditSummary(report: AuditReport) {
  const namesToReview = new Set(
    report.findings
      .filter(
        (finding) =>
          finding.kind === 'conflict' || finding.kind === 'claude-precedence',
      )
      .map((finding) => finding.name.toLowerCase()),
  ).size
  const problems = report.issues.filter((issue) => !isSkillCheck(issue)).length
  const checked = new Set(
    report.issues.filter(isSkillCheck).map((issue) => issue.entryId),
  ).size
  const partial =
    report.roots.some((root) => root.status === 'partial') ||
    report.nestedSearch.status === 'partial'
  const plural = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`
  return {
    namesToReview,
    problems,
    checked,
    partial,
    clean:
      !namesToReview &&
      !problems &&
      !checked &&
      !partial &&
      report.entries.length > 0,
    headline: namesToReview
      ? `${plural(namesToReview, 'skill name', 'skill names')} to review`
      : problems
        ? 'Scan problems to review'
        : checked
          ? `${plural(checked, 'skill', 'skills')} with checks to review`
          : partial
            ? 'Scan incomplete'
            : report.entries.length
              ? 'No issues found in the scanned locations'
              : 'No skills found in the scanned locations',
  }
}
