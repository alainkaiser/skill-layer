import { Check, Link2, ScanSearch, Search, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Field, FieldLabel, Form, Input } from '~/components/ui/field'
import { Path } from '~/components/ui/path'
import { auditDefaults, scanLocalSkills } from '~/lib/api'
import { cn } from '~/lib/cn'
import type {
  AuditEntry,
  AuditFinding,
  AuditIssue,
  AuditReport,
  Harness,
  Visibility,
} from '../../../shared/audit'
import { harnesses } from '../../../shared/audit'
import {
  auditSummary,
  discoveryCounts,
  isSkillCheck,
} from '../../../shared/audit-summary'
import {
  brokenLinkPrompt,
  checksPrompt,
  findingTitles,
} from '../../../shared/fix-prompt'
import {
  harnessAbbreviations,
  harnessNames,
  rootRules,
  ruleSources,
  rulesCheckedOn,
  visibleTo,
} from '../../../shared/harnesses'
import {
  CopiesTable,
  Disclosure,
  pathContext,
  StateLegend,
  ToolState,
  tilde,
} from './audit-display'
import { Finding } from './audit-finding'
import { CopyPrompt } from './copy-prompt'

const checkLabels: Record<string, string> = {
  metadata: 'Metadata',
  portability: 'Portability',
  'missing-resource': 'Missing file',
}

function Group({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="mt-8">
      <h3 className="flex items-baseline gap-2 border-border border-b pb-2 font-semibold">
        {title}
        <span className="font-normal text-muted-foreground text-sm tabular-nums">
          {count}
        </span>
      </h3>
      {children}
    </section>
  )
}

function FindingList({
  report,
  kind,
  defaultOpen = false,
}: {
  report: AuditReport
  kind: AuditFinding['kind']
  defaultOpen?: boolean
}) {
  return report.findings
    .filter((finding) => finding.kind === kind)
    .map((finding) => (
      <Finding
        key={`${finding.kind}:${finding.entryIds.join(',')}`}
        finding={finding}
        report={report}
        defaultOpen={defaultOpen}
      />
    ))
}

function Findings({
  report,
  kind,
  defaultOpen,
}: {
  report: AuditReport
  kind: AuditFinding['kind']
  defaultOpen?: boolean
}) {
  const count = report.findings.filter(
    (finding) => finding.kind === kind,
  ).length
  if (!count) return null
  return (
    <Group title={findingTitles[kind]} count={count}>
      <FindingList report={report} kind={kind} defaultOpen={defaultOpen} />
    </Group>
  )
}

function Reference({
  summary,
  count,
  children,
}: {
  summary: string
  count: number
  children: ReactNode
}) {
  if (!count) return null
  return (
    <Disclosure
      className="border-border border-b"
      summary={<span className="font-medium">{summary}</span>}
    >
      {children}
    </Disclosure>
  )
}

function ByTool({ report }: { report: AuditReport }) {
  return (
    <div className="py-3">
      <p className="text-muted-foreground text-xs">
        Skills each tool should find
      </p>
      <dl className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1">
        {discoveryCounts(report).map(({ harness, skills }) => (
          <div key={harness} className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">{harnessNames[harness]}</dt>
            <dd className="font-medium tabular-nums">{skills}</dd>
          </div>
        ))}
      </dl>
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
    <Group title="Skill checks" count={groups.size}>
      <p className="mt-2 max-w-[64ch] text-muted-foreground">
        Metadata tools may read differently, departures from the Agent Skills
        format, and explicitly linked files that are missing. A portability
        warning doesn’t mean the skill fails in every tool.
      </p>
      {[...groups].map(([entryId, issues]) => {
        const entry = report.entries.find((item) => item.id === entryId)
        if (!entry) return null
        return (
          <Disclosure
            key={entryId}
            className="border-border border-b last:border-b-0"
            summary={<span className="font-medium">{entry.name}</span>}
            meta={`${issues.length} ${issues.length === 1 ? 'check' : 'checks'}`}
          >
            <div className="space-y-3">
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
              <CopiesTable
                report={report}
                entries={[entry]}
                name={entry.name}
              />
              <CopyPrompt prompt={() => checksPrompt(report, entry, issues)} />
            </div>
          </Disclosure>
        )
      })}
    </Group>
  )
}

function ScanProblems({ report }: { report: AuditReport }) {
  const problems = report.issues.filter((issue) => !isSkillCheck(issue))
  if (!problems.length) return null
  const shorten = pathContext(report)
  return (
    <Group title="Scan problems" count={problems.length}>
      <ul className="divide-y divide-border">
        {problems.map((issue) => (
          <li
            key={`${issue.rootId}:${issue.kind}:${issue.path}:${issue.message}`}
            className="space-y-1 py-3"
          >
            <p>{issue.message}</p>
            <p className="wrap-anywhere font-mono text-muted-foreground text-sm sm:text-xs">
              <Path value={shorten(issue.path)} />
            </p>
            {issue.kind === 'broken-link' && (
              <div className="pt-1">
                <CopyPrompt prompt={() => brokenLinkPrompt(report, issue)} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Group>
  )
}

const visibilityOrder: Visibility['state'][] = [
  'expected',
  'conditional',
  'unknown',
  'disabled',
]

function mostVisible(entries: AuditEntry[], harness: Harness) {
  const states = new Set(
    entries.map(
      (entry) =>
        entry.visibility.find((item) => item.harness === harness)?.state,
    ),
  )
  return visibilityOrder.find((state) => states.has(state)) ?? 'not-listed'
}

function AllSkills({ report }: { report: AuditReport }) {
  const [query, setQuery] = useState('')
  const [tool, setTool] = useState<Harness | 'any'>('any')
  const names = new Map<string, AuditEntry[]>()
  for (const entry of report.entries) {
    const key = entry.name.toLowerCase()
    names.set(key, [...(names.get(key) ?? []), entry])
  }
  if (!names.size) return null
  const shown = [...names]
    .filter(
      ([key, entries]) =>
        key.includes(query.trim().toLowerCase()) &&
        (tool === 'any' ||
          entries.some((entry) => visibleTo(entry, tool as Harness))),
    )
    .sort(([a], [b]) => a.localeCompare(b))
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-3 left-3 z-10 size-3.5 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Filter skills by name"
            placeholder="Filter by name…"
            value={query}
            onValueChange={setQuery}
            className="pl-9"
          />
        </div>
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">Expected for tool</legend>
          {(['any', ...harnesses] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={tool === value}
              onClick={() => setTool(value)}
              className={cn(
                'touch-target focus-ring h-8 rounded-md px-2.5 font-medium text-sm transition-colors duration-150',
                tool === value
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {value === 'any' ? 'Any tool' : harnessNames[value]}
            </button>
          ))}
        </fieldset>
        <span
          className="ml-auto text-muted-foreground text-xs tabular-nums"
          aria-live="polite"
        >
          {shown.length} shown
        </span>
      </div>
      <div className="mt-3">
        <StateLegend />
      </div>
      <div
        aria-hidden="true"
        className="mt-3 flex items-center gap-3 border-border border-b pb-2 pl-6 text-muted-foreground text-xs"
      >
        <span className="flex-1">Skill</span>
        <span className="w-14 text-right">Copies</span>
        <span className="flex">
          {harnesses.map((harness) => (
            <span
              key={harness}
              title={harnessNames[harness]}
              className="w-9 text-center"
            >
              {harnessAbbreviations[harness]}
            </span>
          ))}
        </span>
      </div>
      <ul>
        {shown.map(([key, entries]) => (
          <li key={key} className="border-border border-b last:border-b-0">
            <Disclosure
              summary={
                <span className="flex items-center gap-3">
                  <span className="wrap-anywhere min-w-0 flex-1 font-medium">
                    {entries[0].name}
                  </span>
                  <span className="w-14 text-right text-muted-foreground text-xs tabular-nums">
                    {entries.length}
                  </span>
                  <span className="flex shrink-0">
                    {harnesses.map((harness) => (
                      <span key={harness} className="flex w-9 justify-center">
                        <ToolState
                          harness={harness}
                          state={mostVisible(entries, harness)}
                        />
                      </span>
                    ))}
                  </span>
                </span>
              }
            >
              <CopiesTable
                report={report}
                entries={entries}
                name={entries[0].name}
              />
            </Disclosure>
          </li>
        ))}
      </ul>
      {!shown.length && (
        <p className="py-4 text-muted-foreground">
          No skills match this filter.
        </p>
      )}
    </div>
  )
}

function ScanDetails({ report }: { report: AuditReport }) {
  const shorten = pathContext(report)
  return (
    <Disclosure
      className="border-border border-b"
      summary={<span className="font-medium">Scan locations and settings</span>}
      meta={`${report.roots.length} folders checked`}
    >
      <ul className="divide-y divide-border">
        {report.roots.map((root) => {
          const readers = Object.entries(rootRules(root))
            .map(
              ([harness, [state]]) =>
                `${harnessNames[harness as keyof typeof harnessNames]}${state === 'expected' ? '' : ` (${state})`}`,
            )
            .join(', ')
          return (
            <li key={root.id} className="py-2">
              <p className="flex flex-wrap justify-between gap-x-4">
                <span className="wrap-anywhere min-w-0 font-mono text-sm sm:text-xs">
                  <Path value={shorten(root.path)} />
                </span>
                <span
                  className={cn(
                    'text-sm sm:text-xs',
                    root.status === 'partial'
                      ? 'font-medium text-destructive'
                      : root.status === 'missing'
                        ? 'text-muted-foreground'
                        : 'text-foreground',
                  )}
                >
                  {root.status === 'missing'
                    ? 'Not present'
                    : root.status === 'partial'
                      ? 'Incomplete'
                      : 'Checked'}
                </span>
              </p>
              <p className="text-muted-foreground text-sm sm:text-xs">
                {root.label} · documented for {readers || 'no tool'}
              </p>
            </li>
          )
        })}
      </ul>
      {report.projectPath && (
        <p className="wrap-anywhere mt-3 max-w-[64ch] text-muted-foreground">
          {report.repositoryRoot
            ? report.repositoryRoot === report.projectPath
              ? 'The project is a Git repository root, so there are no parent folders to check.'
              : `Parent folders were checked up to the repository root, ${shorten(report.repositoryRoot)}.`
            : 'No Git repository was found above the project, so parent folders were not checked.'}{' '}
          {report.nestedSearch.status === 'partial'
            ? report.nestedSearch.message
            : `Nested project folders: ${report.nestedSearch.message}.`}
        </p>
      )}
      <h4 className="mt-4 font-medium">Settings read</h4>
      <ul className="mt-1 divide-y divide-border">
        {report.settings.map((source) => (
          <li key={source.path} className="py-2">
            <p className="flex flex-wrap justify-between gap-x-4">
              <span>{harnessNames[source.harness]}</span>
              <span className="text-muted-foreground">{source.message}</span>
            </p>
            <p className="wrap-anywhere font-mono text-muted-foreground text-sm sm:text-xs">
              <Path value={shorten(source.path)} />
            </p>
          </li>
        ))}
      </ul>
    </Disclosure>
  )
}

function Results({ report, stale }: { report: AuditReport; stale: boolean }) {
  const summary = auditSummary(report)
  const StatusIcon = summary.clean ? Check : TriangleAlert
  const actionable = report.findings.filter(
    (finding) =>
      finding.kind === 'conflict' || finding.kind === 'claude-precedence',
  )
  const review = actionable.length > 0
  const openFindings = actionable.length <= 3
  const matching = report.findings.filter(
    (finding) => finding.kind === 'matching',
  ).length
  const shared = report.findings.filter(
    (finding) => finding.kind === 'shared',
  ).length
  const skillNames = new Set(
    report.entries.map((entry) => entry.name.toLowerCase()),
  ).size
  return (
    <section aria-label="Audit results" className="mt-10">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full',
            summary.clean
              ? 'bg-accent text-accent-foreground'
              : 'bg-caution/30 text-foreground',
          )}
        >
          <StatusIcon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="font-[520] text-[1.375rem] leading-tight tracking-[-0.015em]">
            {summary.headline}
          </h2>
          <p className="mt-1 text-muted-foreground tabular-nums">
            {report.entries.length}{' '}
            {report.entries.length === 1 ? 'skill location' : 'skill locations'}{' '}
            ·{' '}
            {report.projectPath
              ? `user folders and ${tilde(report, report.projectPath)}`
              : 'user folders only'}{' '}
            · scanned{' '}
            {new Date(report.scannedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </p>
          {stale && (
            <p role="status" className="mt-1 text-sm">
              The project folder above changed. Run the audit again to use it.
            </p>
          )}
        </div>
      </div>
      {summary.partial && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-3 text-destructive"
        >
          {report.nestedSearch.status === 'partial' &&
            `${report.nestedSearch.message} `}
          Some locations could not be fully checked. This report is incomplete
          {summary.problems ? '; see the scan problems below.' : '.'}
        </p>
      )}
      {review || summary.problems || summary.checked ? (
        <>
          <Findings
            report={report}
            kind="conflict"
            defaultOpen={openFindings}
          />
          <Findings
            report={report}
            kind="claude-precedence"
            defaultOpen={openFindings}
          />
          <SkillChecks report={report} />
          <ScanProblems report={report} />
        </>
      ) : (
        <p className="mt-6 max-w-[64ch] text-muted-foreground">
          {report.entries.length === 0
            ? 'No SKILL.md files were found. Open “Scan locations and settings” to see where the audit looked.'
            : summary.partial
              ? 'No conflicts in the folders that could be read.'
              : 'Nothing needs a decision. Every tool gets one version of each skill it finds.'}
        </p>
      )}
      <section aria-label="No action needed" className="mt-12">
        <h3 className="flex items-baseline gap-2 border-border border-b pb-2 font-semibold">
          No action needed
        </h3>
        <ByTool report={report} />
        <div className="border-border border-t">
          <Reference
            summary={`${matching} ${matching === 1 ? 'skill has' : 'skills have'} identical copies`}
            count={matching}
          >
            <FindingList report={report} kind="matching" />
          </Reference>
          <Reference
            summary={`${shared} ${shared === 1 ? 'skill shares' : 'skills share'} one folder between tools`}
            count={shared}
          >
            <FindingList report={report} kind="shared" />
          </Reference>
          <Reference
            summary={`${skillNames === 1 ? '1 skill' : `All ${skillNames} skills`} by tool`}
            count={skillNames}
          >
            <AllSkills report={report} />
          </Reference>
        </div>
        <ScanDetails report={report} />
      </section>
    </section>
  )
}

export function LocalAudit() {
  const [project, setProject] = useState('')
  const [report, setReport] = useState<AuditReport | null>(null)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [scannedFor, setScannedFor] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  useEffect(() => {
    const controller = new AbortController()
    auditDefaults(controller.signal)
      .then((projectPath) => {
        if (projectPath) setProject((current) => current || projectPath)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  async function scan() {
    if (running) return
    const controller = new AbortController()
    requestRef.current = controller
    setRunning(true)
    setError('')
    try {
      const result = await scanLocalSkills(project.trim(), controller.signal)
      if (!controller.signal.aborted) {
        setReport(result)
        setScannedFor(project.trim())
      }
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
  const stale = report !== null && project.trim() !== scannedFor
  return (
    <div className="min-h-dvh">
      <header className="border-border border-b bg-canvas">
        <div className="library-container mx-auto flex h-14 max-w-4xl items-center justify-between gap-4">
          <p className="font-semibold text-lg tracking-[-0.04em]">
            skill layer<span className="text-accent-foreground">.</span>
            <span className="ml-2 font-medium text-muted-foreground text-sm tracking-normal">
              Local audit
            </span>
          </p>
          <p className="text-muted-foreground text-xs max-sm:hidden">
            Read-only · nothing leaves this computer
          </p>
        </div>
      </header>
      <main className="library-container mx-auto max-w-4xl pt-8 pb-16">
        <h1 className="font-[520] text-[1.75rem] leading-tight tracking-[-0.02em]">
          Which skills will your agents find?
        </h1>
        <p className="mt-2 max-w-[64ch] text-muted-foreground">
          Checks the skill folders Claude Code, Codex, Grok Build (formerly
          Cursor) and the Grok Build CLI read, finds copies that conflict, and
          compares whole folders. Nothing is installed, changed, or sent
          anywhere.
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
              aria-invalid={!!error}
              className="aria-invalid:border-destructive"
              aria-describedby={
                error ? 'audit-error audit-scope' : 'audit-scope'
              }
              spellCheck={false}
              autoCapitalize="off"
              onValueChange={(value) => {
                setProject(value)
                setError('')
              }}
            />
            {error && (
              <p
                id="audit-error"
                role="alert"
                className="field-copy text-destructive"
              >
                {error}
              </p>
            )}
          </Field>
          <p id="audit-scope" className="-mt-2 text-muted-foreground">
            Leave blank for your user skill folders only. A project adds its
            own, parent and nested skill folders.
          </p>
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              type="submit"
              disabled={running}
              focusableWhenDisabled={running}
            >
              <ScanSearch
                aria-hidden="true"
                className={cn(
                  running && 'animate-pulse motion-reduce:animate-none',
                )}
              />
              {running
                ? 'Running audit…'
                : report
                  ? 'Run audit again'
                  : 'Run audit'}
            </Button>
            {running && (
              <Button
                variant="ghost"
                onClick={() => {
                  requestRef.current?.abort()
                  setRunning(false)
                }}
              >
                Cancel
              </Button>
            )}
            <span role="status" className="text-muted-foreground">
              {running ? 'Reading local skill definitions…' : ''}
            </span>
          </div>
        </Form>
        {report && <Results key={report.id} report={report} stale={stale} />}
        <Disclosure
          className="mt-10 border-border border-t"
          summary={
            <span className="font-medium text-muted-foreground">
              What this audit covers
            </span>
          }
        >
          <div className="max-w-[64ch] space-y-3 text-muted-foreground">
            <p>
              Checks .agents/skills, .claude/skills, .codex/skills,
              .cursor/skills and .grok/skills in your home folder and the
              project folder you choose, the .claude, .agents and .grok skill
              folders of its parents up to the Git repository root, nested
              .agents, .claude, .cursor and .grok skill folders inside the
              project, and the Claude Code managed and Codex admin folders. It
              follows skill-folder links and reads SKILL.md definitions locally.
            </p>
            <p>
              Expected discovery uses Claude Code, Codex, Grok Build and Grok
              Build CLI documentation checked {rulesCheckedOn}, the folders
              Codex 0.172.0 lists in practice, and the skill entries in
              ~/.codex/config.toml and Claude Code’s user, project and local
              settings. It doesn’t show what a running session has loaded.
            </p>
            <p>
              Compare copies checks complete folders on request: relative paths,
              sizes, line counts and SHA-256 digests. File contents aren’t shown
              and scripts are never run.
            </p>
            <p>
              Plugins, bundled and unsynced account skills, managed settings,
              custom locations, hidden folders, and folders inside another skill
              are excluded. Scans stop at eight directory levels, 5,000 entries,
              2,000 skills, 256 KiB per file, 16 MiB total, or 20 seconds;
              results collected before a limit are kept and marked incomplete.
            </p>
            <p>
              Copy fix prompt prepares text for an agent you choose. Skill Layer
              never edits, removes, or installs skills. For a terminal report,
              run <code className="font-mono">npx skill-layer audit</code>.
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
        </Disclosure>
      </main>
    </div>
  )
}
