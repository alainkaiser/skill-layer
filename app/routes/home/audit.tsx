import { Check, Link2, ScanSearch, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Field, FieldLabel, Form, Input } from '~/components/ui/field'
import { scanLocalSkills } from '~/lib/api'
import type {
  AuditEntry,
  AuditFinding,
  AuditIssue,
  AuditReport,
} from '../../../shared/audit'
import { harnesses, skillCheckKinds } from '../../../shared/audit'
import {
  brokenLinkPrompt,
  checksPrompt,
  findingTitles,
} from '../../../shared/fix-prompt'
import {
  harnessNames,
  rootRules,
  ruleSources,
  rulesCheckedOn,
} from '../../../shared/harnesses'
import { Finding, Location } from './audit-finding'
import { CopyPrompt } from './copy-prompt'

const checkLabels: Record<string, string> = {
  metadata: 'Metadata',
  portability: 'Portability',
  'missing-resource': 'Missing file',
}

function isSkillCheck(issue: AuditIssue) {
  return (skillCheckKinds as readonly string[]).includes(issue.kind)
}

function Section({
  title,
  count,
  open = false,
  children,
}: {
  title: string
  count: number
  open?: boolean
  children: React.ReactNode
}) {
  return (
    <details open={open} className="border-border border-t py-4">
      <summary className="focus-ring cursor-pointer rounded-sm font-semibold">
        {title}{' '}
        <span className="ml-1 font-normal text-muted-foreground tabular-nums">
          {count}
        </span>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}

function Findings({
  report,
  kind,
  open = false,
}: {
  report: AuditReport
  kind: AuditFinding['kind']
  open?: boolean
}) {
  const findings = report.findings.filter((finding) => finding.kind === kind)
  if (!findings.length) return null
  return (
    <Section title={findingTitles[kind]} count={findings.length} open={open}>
      {findings.map((finding) => (
        <Finding
          key={`${finding.kind}:${finding.entryIds.join(',')}`}
          finding={finding}
          report={report}
        />
      ))}
    </Section>
  )
}

function ByTool({ report }: { report: AuditReport }) {
  return (
    <div className="mb-5">
      <h3 className="font-semibold">Expected discovery by tool</h3>
      <dl className="mt-2 divide-y divide-border border-border border-y">
        {harnesses.map((harness) => {
          const counts = new Map<string, number>()
          for (const entry of report.entries) {
            const state = entry.visibility.find(
              (item) => item.harness === harness,
            )?.state
            if (state && state !== 'not-listed')
              counts.set(state, (counts.get(state) ?? 0) + 1)
          }
          const parts = (
            ['expected', 'conditional', 'disabled', 'unknown'] as const
          )
            .filter((state) => counts.get(state))
            .map((state) => `${counts.get(state)} ${state}`)
          return (
            <div
              key={harness}
              className="flex flex-wrap justify-between gap-x-4 py-2"
            >
              <dt className="font-medium">{harnessNames[harness]}</dt>
              <dd className="text-muted-foreground tabular-nums">
                {parts.length ? parts.join(' · ') : 'No locations found'}
              </dd>
            </div>
          )
        })}
      </dl>
      <p className="mt-2 max-w-[80ch] text-muted-foreground">
        Counts skill locations from tool documentation checked {rulesCheckedOn},
        assuming each tool starts in the chosen project. Explicit settings are
        applied where readable. This is not what a running session has loaded.
      </p>
    </div>
  )
}

function SkillChecks({ report }: { report: AuditReport }) {
  const groups = new Map<string, AuditIssue[]>()
  for (const issue of report.issues)
    if (issue.entryId !== null && isSkillCheck(issue))
      groups.set(issue.entryId, [...(groups.get(issue.entryId) ?? []), issue])
  if (!groups.size) return null
  return (
    <Section title="Skill checks" count={groups.size} open>
      <p className="max-w-[80ch] text-muted-foreground">
        Metadata that tools may read differently, departures from the Agent
        Skills format, and explicitly linked files that are missing. Portability
        warnings don’t mean the skill fails in every tool.
      </p>
      <ul className="mt-2 divide-y divide-border">
        {[...groups].map(([entryId, issues]) => {
          const entry = report.entries.find((item) => item.id === entryId)
          if (!entry) return null
          return (
            <li key={entryId} className="space-y-2 py-3">
              <p className="break-words font-medium">{entry.name}</p>
              <ul className="space-y-1">
                {issues.map((issue) => (
                  <li key={`${issue.kind}:${issue.message}`}>
                    <span className="font-medium">
                      {checkLabels[issue.kind]}:
                    </span>{' '}
                    {issue.message}
                  </li>
                ))}
              </ul>
              <ul aria-label={`Location of ${entry.name}`}>
                <Location entry={entry} name={entry.name} />
              </ul>
              <div className="flex flex-wrap items-center gap-2">
                <CopyPrompt
                  prompt={() => checksPrompt(report, entry, issues)}
                />
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function ScanProblems({ report }: { report: AuditReport }) {
  const problems = report.issues.filter((issue) => !isSkillCheck(issue))
  if (!problems.length) return null
  return (
    <Section title="Scan problems" count={problems.length} open>
      <ul className="divide-y divide-border">
        {problems.map((issue) => (
          <li
            key={`${issue.rootId}:${issue.kind}:${issue.path}:${issue.message}`}
            className="space-y-1 py-3"
          >
            <p>{issue.message}</p>
            <p className="break-all font-mono text-muted-foreground text-sm sm:text-xs">
              {issue.path}
            </p>
            {issue.kind === 'broken-link' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <CopyPrompt prompt={() => brokenLinkPrompt(report, issue)} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

function AllSkills({ report }: { report: AuditReport }) {
  const names = new Map<string, AuditEntry[]>()
  for (const entry of report.entries) {
    const key = entry.name.toLowerCase()
    names.set(key, [...(names.get(key) ?? []), entry])
  }
  if (!names.size) return null
  return (
    <Section title="All skills" count={names.size}>
      <ul className="divide-y divide-border">
        {[...names]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entries]) => (
            <li key={key} className="space-y-2 py-3">
              <p className="break-words font-medium">{entries[0].name}</p>
              <ul
                className="space-y-3"
                aria-label={`Locations for ${entries[0].name}`}
              >
                {entries.map((entry) => (
                  <Location
                    key={entry.id}
                    entry={entry}
                    name={entries[0].name}
                  />
                ))}
              </ul>
            </li>
          ))}
      </ul>
    </Section>
  )
}

function ScanLocations({ report }: { report: AuditReport }) {
  return (
    <details className="border-border border-t py-4">
      <summary className="focus-ring cursor-pointer rounded-sm font-semibold">
        Scan locations and settings
      </summary>
      <ul className="mt-3 space-y-3">
        {report.roots.map((root) => {
          const readers = Object.entries(rootRules(root))
            .map(
              ([harness, [state]]) =>
                `${harnessNames[harness as keyof typeof harnessNames]}${state === 'expected' ? '' : ` (${state})`}`,
            )
            .join(', ')
          return (
            <li key={root.id}>
              <p className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <span className="wrap-anywhere min-w-0">{root.label}</span>
                <span className="text-muted-foreground">
                  {root.status === 'missing'
                    ? 'Not present'
                    : root.status === 'partial'
                      ? 'Incomplete'
                      : 'Checked'}
                </span>
              </p>
              <p className="mt-1 break-all font-mono text-muted-foreground text-sm sm:text-xs">
                {root.path}
              </p>
              <p className="text-muted-foreground text-sm sm:text-xs">
                Documented for: {readers || 'none'}
              </p>
            </li>
          )
        })}
      </ul>
      {report.projectPath && (
        <p className="wrap-anywhere mt-3 max-w-[80ch] text-muted-foreground">
          {report.repositoryRoot
            ? report.repositoryRoot === report.projectPath
              ? 'The project is a Git repository root, so there are no parent folders to check.'
              : `Parent folders were checked up to the repository root, ${report.repositoryRoot}.`
            : 'No Git repository was found above the project, so parent folders were not checked.'}{' '}
          {report.nestedSearch.status === 'partial'
            ? report.nestedSearch.message
            : `Nested project folders: ${report.nestedSearch.message}.`}
        </p>
      )}
      <h3 className="mt-4 font-medium">Settings read</h3>
      <ul className="mt-2 space-y-2">
        {report.settings.map((source) => (
          <li key={source.path}>
            <p className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span>{harnessNames[source.harness]}</span>
              <span className="text-muted-foreground">{source.message}</span>
            </p>
            <p className="break-all font-mono text-muted-foreground text-sm sm:text-xs">
              {source.path}
            </p>
          </li>
        ))}
      </ul>
    </details>
  )
}

function Results({ report }: { report: AuditReport }) {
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
  const StatusIcon =
    namesToReview || problems || checked || partial ? TriangleAlert : Check
  return (
    <section aria-label="Audit results" className="mt-8">
      <div className="mb-5 flex items-start gap-3">
        <StatusIcon
          aria-hidden="true"
          className="mt-1 size-4 shrink-0 text-primary"
        />
        <div className="min-w-0">
          <h2 className="font-semibold text-lg">
            {namesToReview
              ? `${namesToReview} ${namesToReview === 1 ? 'skill name' : 'skill names'} to review`
              : problems
                ? 'Scan problems to review'
                : checked
                  ? `${checked} ${checked === 1 ? 'skill' : 'skills'} with checks to review`
                  : partial
                    ? 'Scan incomplete'
                    : 'No issues found in the scanned locations'}
          </h2>
          <p className="mt-1 text-muted-foreground tabular-nums">
            {report.entries.length} skill locations checked ·{' '}
            {new Date(report.scannedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
          <p className="mt-1 break-all text-muted-foreground">
            {report.projectPath
              ? `User folders and ${report.projectPath}`
              : 'User skill folders only'}
          </p>
        </div>
      </div>
      {partial && (
        <p
          role="status"
          className="mb-5 border-border border-l-2 pl-3 text-destructive"
        >
          Some locations could not be fully checked. Review the scan problems
          below; this is an incomplete report.
        </p>
      )}
      <ByTool report={report} />
      <Findings report={report} kind="conflict" open />
      <Findings report={report} kind="claude-precedence" open />
      <SkillChecks report={report} />
      <ScanProblems report={report} />
      <Findings report={report} kind="matching" />
      <Findings report={report} kind="shared" />
      <AllSkills report={report} />
      <ScanLocations report={report} />
    </section>
  )
}

export function LocalAudit() {
  const [project, setProject] = useState('')
  const [report, setReport] = useState<AuditReport | null>(null)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  async function scan() {
    if (running) return
    const controller = new AbortController()
    requestRef.current = controller
    setRunning(true)
    setError('')
    setReport(null)
    try {
      const result = await scanLocalSkills(project, controller.signal)
      if (!controller.signal.aborted) setReport(result)
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : 'The audit could not finish. Try again.',
        )
    } finally {
      if (!controller.signal.aborted) setRunning(false)
    }
  }
  return (
    <div className="library-container pt-6 pb-10 sm:pt-8">
      <h1 className="font-semibold text-2xl tracking-tight">Local audit</h1>
      <p className="mt-2 max-w-[70ch] text-muted-foreground">
        See which skill copies your tools may discover, how copies differ, and
        what wasn’t checked. Nothing is installed, changed, or added to your
        library.
      </p>
      <Form className="mt-6 max-w-xl" onFormSubmit={() => void scan()}>
        <Field name="project">
          <FieldLabel>
            Project folder{' '}
            <span className="font-normal text-muted-foreground">
              · optional
            </span>
          </FieldLabel>
          <Input
            name="project"
            value={project}
            readOnly={running}
            placeholder="/path/to/your/project"
            aria-describedby="audit-scope"
            onValueChange={(value) => {
              setProject(value)
              setReport(null)
              setError('')
            }}
          />
        </Field>
        <p id="audit-scope" className="text-muted-foreground">
          Leave blank to check your user skill folders. Add the folder where you
          start your tools to include its project, parent and nested skills.
        </p>
        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            type="submit"
            disabled={running}
            focusableWhenDisabled={running}
          >
            <ScanSearch aria-hidden="true" />
            {running ? 'Scanning…' : report ? 'Scan again' : 'Run audit'}
          </Button>
          <span role="status" className="text-muted-foreground">
            {running
              ? 'Reading local skill definitions…'
              : report
                ? 'Scan finished'
                : ''}
          </span>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </Form>
      {report && <Results key={report.id} report={report} />}
      <details className="mt-6 border-border border-t pt-4">
        <summary className="focus-ring cursor-pointer rounded-sm font-medium text-muted-foreground">
          What this audit covers
        </summary>
        <div className="mt-3 max-w-[80ch] space-y-3 text-muted-foreground">
          <p>
            Checks .agents/skills, .claude/skills, .codex/skills, and
            .cursor/skills in your home folder and the project folder you
            choose, the .claude and .agents skill folders of its parents up to
            the Git repository root, nested .agents, .claude and .cursor skill
            folders inside the project, and the Claude Code managed and Codex
            admin folders. It follows skill-folder links and reads SKILL.md
            definitions locally. No file contents are sent to an external
            service.
          </p>
          <p>
            Expected discovery uses Claude Code, Codex and Cursor documentation
            checked {rulesCheckedOn}, and the skill entries in
            ~/.codex/config.toml and Claude Code’s user, project and local
            settings. Unknown or undocumented behavior is labeled as such. It
            doesn’t show what a running session has loaded.
          </p>
          <p>
            Compare copies checks complete folders on request: relative paths,
            sizes, line counts and SHA-256 digests of scripts, references and
            assets. File contents aren’t shown and scripts are never run.
            Matching SKILL.md files alone don’t make folders interchangeable.
          </p>
          <p>
            Skill checks compare frontmatter with the Agent Skills format while
            respecting documented tool extensions, and look for missing files
            named in explicit Markdown links. Paths mentioned in prose or code
            aren’t checked.
          </p>
          <p>
            Plugins, bundled and account skills that haven’t synced, managed
            settings, custom locations, hidden folders, and folders inside
            another skill are excluded. The report is a snapshot, not a security
            or code-quality audit.
          </p>
          <p>
            Scans stop at eight directory levels, 5,000 entries, 2,000 skills,
            256 KiB per file, 16 MiB total, or 20 seconds; the nested-folder
            search at six levels and 20,000 entries. Results collected before a
            limit are kept, and locations that could not be fully checked are
            reported.
          </p>
          <p>
            Copy fix prompt prepares text describing a finding for an agent you
            choose. Skill Layer never edits, removes, or installs skills.
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link2 aria-hidden="true" className="size-4 shrink-0" />
            {ruleSources.map((source) => (
              <a
                key={source.url}
                className="focus-ring rounded-sm underline underline-offset-2"
                href={source.url}
                target="_blank"
                rel="noreferrer"
              >
                {source.label}
              </a>
            ))}
          </p>
        </div>
      </details>
    </div>
  )
}
