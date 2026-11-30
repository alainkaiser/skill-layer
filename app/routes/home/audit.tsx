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

function Findings({
  report,
  kind,
}: {
  report: AuditReport
  kind: AuditFinding['kind']
}) {
  const findings = report.findings.filter((finding) => finding.kind === kind)
  if (!findings.length) return null
  return (
    <Group title={findingTitles[kind]} count={findings.length}>
      {findings.map((finding) => (
        <Finding
          key={`${finding.kind}:${finding.entryIds.join(',')}`}
          finding={finding}
          report={report}
        />
      ))}
    </Group>
  )
}

function ByTool({ report }: { report: AuditReport }) {
  const names = (harness: Harness) =>
    new Set(
      report.entries
        .filter((entry) => visibleTo(entry, harness))
        .map((entry) => entry.name.toLowerCase()),
    ).size
  return (
    <dl className="mt-6 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
      {discoveryCounts(report).map(({ harness, counts }) => (
        <div key={harness} className="bg-background px-4 py-3">
          <dt className="font-medium">{harnessNames[harness]}</dt>
          <dd className="mt-0.5">
            <span className="font-semibold text-xl tabular-nums tracking-tight">
              {names(harness)}
            </span>{' '}
            <span className="text-muted-foreground">
              {names(harness) === 1 ? 'skill' : 'skills'} expected
            </span>
            <span className="mt-0.5 block text-muted-foreground text-xs tabular-nums">
              {counts.length
                ? counts
                    .map(({ state, count }) => `${count} ${state}`)
                    .join(' · ')
                : 'No locations found'}{' '}
              {counts.length
                ? counts.reduce((sum, { count }) => sum + count, 0) === 1
                  ? 'location'
                  : 'locations'
                : ''}
            </span>
          </dd>
        </div>
      ))}
    </dl>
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
    <Group title="All skills" count={names.size}>
      <div className="mt-3 flex flex-wrap items-center gap-2">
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
      <ul className="mt-2">
        {shown.map(([key, entries]) => (
          <li key={key} className="border-border border-b last:border-b-0">
            <Disclosure
              summary={
                <span className="flex items-center gap-3">
                  <span className="wrap-anywhere min-w-0 flex-1 font-medium">
                    {entries[0].name}
                  </span>
                  <span className="flex shrink-0 gap-2">
                    {harnesses.map((harness) => (
                      <ToolState
                        key={harness}
                        harness={harness}
                        state={
                          entries.some((entry) => visibleTo(entry, harness))
                            ? 'expected'
                            : 'not-listed'
                        }
                      />
                    ))}
                  </span>
                </span>
              }
              meta={`${entries.length} ${entries.length === 1 ? 'copy' : 'copies'}`}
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
    </Group>
  )
}

function ScanDetails({ report }: { report: AuditReport }) {
  const shorten = pathContext(report)
  return (
    <Disclosure
      className="mt-8 border-border border-t"
      summary={
        <span className="font-semibold">Scan locations and settings</span>
      }
      meta={`${report.roots.length} locations`}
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
  const review = report.findings.some(
    (finding) =>
      finding.kind === 'conflict' || finding.kind === 'claude-precedence',
  )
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
          <h2 className="font-semibold text-xl tracking-tight">
            {summary.headline}
          </h2>
          <p className="mt-1 text-muted-foreground tabular-nums">
            {report.entries.length} skill locations ·{' '}
            {report.projectPath
              ? `user folders and ${tilde(report, report.projectPath)}`
              : 'user folders only'}{' '}
            ·{' '}
            {new Date(report.scannedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
          {stale && (
            <p role="status" className="mt-1 text-sm">
              The folder changed. Scan again to include it.
            </p>
          )}
        </div>
      </div>
      {summary.partial && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-3 text-destructive"
        >
          Some locations could not be fully checked. This report is incomplete;
          see the scan problems below.
        </p>
      )}
      <ByTool report={report} />
      <div className="mt-4">
        <StateLegend />
      </div>
      {review || summary.problems || summary.checked ? null : (
        <p className="mt-8 text-muted-foreground">
          Nothing needs a decision. Matching copies and shared files are listed
          below for reference.
        </p>
      )}
      <Findings report={report} kind="conflict" />
      <Findings report={report} kind="claude-precedence" />
      <SkillChecks report={report} />
      <ScanProblems report={report} />
      <Findings report={report} kind="matching" />
      <Findings report={report} kind="shared" />
      <AllSkills report={report} />
      <ScanDetails report={report} />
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
      const result = await scanLocalSkills(project, controller.signal)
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
        <div className="library-container mx-auto flex h-14 items-center justify-between gap-4">
          <p className="font-semibold text-lg tracking-[-0.04em]">
            skill layer<span className="text-primary">.</span>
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
        <h1 className="font-semibold text-2xl tracking-tight">
          Which skills will your agents find?
        </h1>
        <p className="mt-2 max-w-[64ch] text-muted-foreground">
          Checks the skill folders Claude Code, Codex and Cursor read, finds
          copies that conflict, and compares whole folders. Nothing is
          installed, changed, or sent anywhere.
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
              spellCheck={false}
              autoCapitalize="off"
              onValueChange={(value) => {
                setProject(value)
                setError('')
              }}
            />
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
              {running ? 'Scanning…' : report ? 'Scan again' : 'Run audit'}
            </Button>
            <span role="status" className="text-muted-foreground">
              {running ? 'Reading local skill definitions…' : ''}
            </span>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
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
              Checks .agents/skills, .claude/skills, .codex/skills, and
              .cursor/skills in your home folder and the project folder you
              choose, the .claude and .agents skill folders of its parents up to
              the Git repository root, nested .agents, .claude and .cursor skill
              folders inside the project, and the Claude Code managed and Codex
              admin folders. It follows skill-folder links and reads SKILL.md
              definitions locally.
            </p>
            <p>
              Expected discovery uses Claude Code, Codex and Cursor
              documentation checked {rulesCheckedOn}, and the skill entries in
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
