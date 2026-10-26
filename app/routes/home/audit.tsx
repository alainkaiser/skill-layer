import {
  Check,
  ChevronDown,
  Link2,
  ScanSearch,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { Field, FieldLabel, Form, Input } from '~/components/ui/field'
import { scanLocalSkills } from '~/lib/api'
import type {
  AuditEntry,
  AuditFinding,
  AuditReport,
} from '../../../shared/audit'

const findingCopy = {
  conflict: {
    label: 'Different definitions',
    description:
      'These names match, ignoring case, but their SKILL.md files differ. Compare the paths and decide which instructions you intend to use. This does not prove one overrides another.',
  },
  matching: {
    label: 'Matching definitions',
    description:
      'Separate files have the same name and identical SKILL.md contents. Supporting files were not compared. Independent copies can drift; compare the complete folders before consolidating them.',
  },
  shared: {
    label: 'Shared file',
    description:
      'These paths reach the same file through folder links or hardlinks. This is normal sharing, not redundant installed copies. No cleanup is suggested.',
  },
  'claude-precedence': {
    label: 'Claude Code precedence',
    description:
      'For this folder name, Claude Code documents that the personal skill takes precedence over the project skill. Check /skills in the intended session before making changes; managed settings and other locations are outside this scan.',
  },
}

function Location({ entry, name }: { entry: AuditEntry; name: string }) {
  return (
    <li className="min-w-0">
      <p className="break-all font-mono text-sm sm:text-xs">{entry.path}</p>
      {entry.path !== entry.target && (
        <p className="mt-1 break-all text-muted-foreground text-sm sm:text-xs">
          Links to <span className="font-mono">{entry.target}</span>
        </p>
      )}
      {entry.name !== name && (
        <p className="text-muted-foreground text-sm">
          Declared name: {entry.name}
        </p>
      )}
    </li>
  )
}

function Finding({
  finding,
  entries,
}: {
  finding: AuditFinding
  entries: AuditEntry[]
}) {
  const copy = findingCopy[finding.kind]
  const locations = entries.filter((entry) =>
    finding.entryIds.includes(entry.id),
  )
  const groups = new Map<string, AuditEntry[]>()
  for (const entry of locations) {
    const group = groups.get(entry.contentGroup) ?? []
    group.push(entry)
    groups.set(entry.contentGroup, group)
  }
  return (
    <details className="border-border border-b last:border-b-0">
      <summary className="focus-ring flex cursor-pointer list-none items-start gap-3 rounded-sm py-3 [&::-webkit-details-marker]:hidden">
        <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 flex-1 break-words font-medium">
          {finding.name}
        </span>
        <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
          {finding.entryIds.length} locations
        </span>
      </summary>
      <div className="space-y-3 pb-4 pl-7">
        <p className="max-w-[80ch] text-muted-foreground">{copy.description}</p>
        {finding.kind === 'conflict' ? (
          <>
            <p className="max-w-[80ch] text-muted-foreground">
              Locations in the same content group have identical SKILL.md files.
              Group numbers do not indicate which is newer or preferred.
            </p>
            {[...groups].map(([group, members]) => (
              <div key={group} className="space-y-2">
                <h3 className="font-medium">
                  Content group {group} · {members.length}{' '}
                  {members.length === 1 ? 'location' : 'locations'}
                </h3>
                <ul
                  className="space-y-2"
                  aria-label={`Content group ${group} for ${finding.name}`}
                >
                  {members.map((entry) => (
                    <Location
                      key={entry.id}
                      entry={entry}
                      name={finding.name}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </>
        ) : (
          <ul
            className="space-y-2"
            aria-label={`Locations for ${finding.name}`}
          >
            {locations.map((entry) => (
              <Location key={entry.id} entry={entry} name={finding.name} />
            ))}
          </ul>
        )}
      </div>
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
    <details open={open} className="border-border border-t py-4">
      <summary className="focus-ring cursor-pointer rounded-sm font-semibold">
        {findingCopy[kind].label}{' '}
        <span className="ml-1 font-normal text-muted-foreground">
          {findings.length}
        </span>
      </summary>
      <div className="mt-2">
        {findings.map((finding) => (
          <Finding
            key={finding.entryIds.join(',')}
            finding={finding}
            entries={report.entries}
          />
        ))}
      </div>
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
  const partial = report.roots.some((root) => root.status === 'partial')
  const StatusIcon =
    namesToReview || report.issues.length || partial ? TriangleAlert : Check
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
              : report.issues.length
                ? 'Scan problems to review'
                : partial
                  ? 'Scan incomplete'
                  : 'No issues found in the scanned locations'}
          </h2>
          <p className="mt-1 text-muted-foreground">
            {report.entries.length} skill locations checked ·{' '}
            {new Date(report.scannedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
          <p className="mt-1 break-all text-muted-foreground text-sm">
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
      <Findings report={report} kind="conflict" open />
      <Findings report={report} kind="claude-precedence" open />
      {report.issues.length > 0 && (
        <details open className="border-border border-t py-4">
          <summary className="focus-ring cursor-pointer rounded-sm font-semibold">
            Scan problems{' '}
            <span className="ml-1 font-normal text-muted-foreground">
              {report.issues.length}
            </span>
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {report.issues.map((issue) => (
              <li
                key={`${issue.rootId}:${issue.path}:${issue.kind}`}
                className="space-y-1 py-3"
              >
                <p>{issue.message}</p>
                <p className="break-all font-mono text-muted-foreground text-sm sm:text-xs">
                  {issue.path}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Findings report={report} kind="matching" />
      <Findings report={report} kind="shared" />
      <details className="border-border border-t py-4">
        <summary className="focus-ring cursor-pointer rounded-sm font-semibold">
          Scan locations
        </summary>
        <ul className="mt-3 space-y-3">
          {report.roots.map((root) => (
            <li key={root.id}>
              <p className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <span>{root.label}</span>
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
            </li>
          ))}
        </ul>
      </details>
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
        See where your skills are shared, copied, or in conflict. Nothing is
        installed, changed, or added to your library.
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
          Leave blank to check your user skill folders. Add a project to compare
          its skills with your global setup.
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
      {report && <Results report={report} />}
      <details className="mt-6 border-border border-t pt-4">
        <summary className="focus-ring cursor-pointer rounded-sm font-medium text-muted-foreground">
          What this audit covers
        </summary>
        <div className="mt-3 max-w-[80ch] space-y-3 text-muted-foreground">
          <p>
            Checks .agents/skills, .claude/skills, .codex/skills, and
            .cursor/skills in your home folder and the exact project folder you
            choose. It follows skill-folder links and reads SKILL.md definitions
            locally, including file links that resolve to regular files. No file
            contents are sent to an external service.
          </p>
          <p>
            It compares definitions, not supporting scripts or resources.
            Matching files are not proof that complete skill folders are
            interchangeable. A shared link is normal and needs no cleanup.
          </p>
          <p>
            Plugin caches, bundled and managed skills, custom locations, hidden
            folders, and parent or nested project folders are excluded. Tool
            settings and running sessions may change which skills are active.
            The report is a snapshot, not a security or code-quality audit.
          </p>
          <p>
            Scans stop at eight directory levels, 5,000 entries, 2,000 skills,
            256 KiB per file, 16 MiB total, or 20 seconds. Results collected
            before a limit are retained, and locations that could not be fully
            checked are reported.
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link2 aria-hidden="true" className="size-4 shrink-0" />
            <a
              className="focus-ring rounded-sm underline underline-offset-2"
              href="https://developers.openai.com/codex/skills"
              target="_blank"
              rel="noreferrer"
            >
              Codex discovery
            </a>
            <a
              className="focus-ring rounded-sm underline underline-offset-2"
              href="https://code.claude.com/docs/en/skills#resolve-skills-that-share-a-name"
              target="_blank"
              rel="noreferrer"
            >
              Claude Code precedence
            </a>
            <a
              className="focus-ring rounded-sm underline underline-offset-2"
              href="https://cursor.com/docs/skills"
              target="_blank"
              rel="noreferrer"
            >
              Cursor discovery
            </a>
          </p>
        </div>
      </details>
    </div>
  )
}
