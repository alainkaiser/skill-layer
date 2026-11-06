import { ChevronDown, GitCompareArrows } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '~/components/ui/button'
import { compareSkillCopies } from '~/lib/api'
import type {
  AuditEntry,
  AuditFinding,
  AuditReport,
  CompareFile,
  CompareResult,
} from '../../../shared/audit'
import {
  describeState,
  findingPrompt,
  formatBytes,
} from '../../../shared/fix-prompt'
import {
  harnessNames,
  nameResolution,
  visibilityLabels,
} from '../../../shared/harnesses'
import { CopyPrompt } from './copy-prompt'

const findingDescriptions: Record<AuditFinding['kind'], string> = {
  conflict:
    'These names match, ignoring case, but their SKILL.md files differ. Locations in the same content group have identical SKILL.md files; group numbers don’t indicate which is newer or preferred.',
  matching:
    'Separate files have the same name and identical SKILL.md contents. That shows the definitions match, not the complete folders; compare copies to check scripts, references and assets.',
  shared:
    'These paths reach the same SKILL.md through folder links, file links or hardlinks. Sharing is normal and needs no cleanup.',
  'claude-precedence':
    'Claude Code documents enterprise over personal over project for skills sharing a folder name. Locations are listed in that order: the first is expected to run as /name. Check /skills in the session you use.',
}

export function Discovery({ entry }: { entry: AuditEntry }) {
  return (
    <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-sm sm:text-xs">
      {entry.visibility.map((item) => (
        <div key={item.harness} className="contents">
          <dt className="font-medium">{harnessNames[item.harness]}</dt>
          <dd className="text-muted-foreground">
            {item.state === 'not-listed'
              ? 'Not a listed location'
              : `${visibilityLabels[item.state][0].toUpperCase()}${visibilityLabels[item.state].slice(1)} · ${item.reason}`}
            {item.note && ` · ${item.note}`}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function Location({ entry, name }: { entry: AuditEntry; name: string }) {
  return (
    <li className="min-w-0">
      <p className="break-all font-mono text-sm sm:text-xs">{entry.path}</p>
      {entry.path !== entry.target && (
        <p className="mt-1 break-all text-muted-foreground text-sm sm:text-xs">
          Links to <span className="font-mono">{entry.target}</span>
        </p>
      )}
      {entry.name.toLowerCase() !== name.toLowerCase() && (
        <p className="text-muted-foreground">Declared name: {entry.name}</p>
      )}
      {entry.synced && (
        <p className="text-muted-foreground">
          Synced from claude.ai. Claude Code manages this copy; change it on
          claude.ai, because a later sync can overwrite local edits.
        </p>
      )}
      <Discovery entry={entry} />
    </li>
  )
}

const areaLabels: Record<CompareFile['area'], string> = {
  definition: 'Definition',
  scripts: 'Script',
  references: 'Reference',
  assets: 'Asset',
  other: 'Other file',
}

function comparisonSummary(result: CompareResult, kind: AuditFinding['kind']) {
  if (result.copies.every((copy) => copy.status === 'unreadable'))
    return 'The folders could not be read.'
  const complete = result.copies.every((copy) => copy.status === 'complete')
  const groups = new Set(result.copies.map((copy) => copy.packageGroup))
  if (complete && groups.size === 1)
    return result.copies.every((copy, index) => !index || copy.sameFolderAs)
      ? 'These locations reach the same folder.'
      : `The complete folders are identical: ${result.identicalFiles} ${result.identicalFiles === 1 ? 'file' : 'files'}.`
  const differing = `${result.differences.length} ${result.differences.length === 1 ? 'path differs' : 'paths differ'}`
  const definition =
    kind === 'matching' || kind === 'shared'
      ? 'SKILL.md matches; '
      : result.definitionBody === 'unknown'
        ? ''
        : `SKILL.md differs (${[...result.definitionFields, ...(result.definitionBody === 'different' ? ['body'] : [])].join(', ') || 'formatting'}); `
  return `${definition}${differing}${complete ? '.' : ', and some files were not compared.'}`
}

function ComparePanel({
  result,
  kind,
}: {
  result: CompareResult
  kind: AuditFinding['kind']
}) {
  return (
    <section
      aria-label={`Folder comparison for ${result.name}`}
      className="space-y-3"
    >
      <p className="font-medium">{comparisonSummary(result, kind)}</p>
      <ul className="space-y-2" aria-label="Compared copies">
        {result.copies.map((copy) => (
          <li key={copy.entryId} className="flex min-w-0 gap-3">
            <span className="w-4 shrink-0 font-medium">{copy.label}</span>
            <div className="min-w-0 flex-1">
              <p className="break-all font-mono text-sm sm:text-xs">
                {copy.folder}
              </p>
              <p className="text-muted-foreground tabular-nums">
                {copy.status === 'unreadable'
                  ? 'Could not be read'
                  : `${copy.files} ${copy.files === 1 ? 'file' : 'files'} · ${formatBytes(copy.bytes)}${copy.sameFolderAs ? ` · same folder as ${copy.sameFolderAs}` : copy.packageGroup ? ` · folder group ${copy.packageGroup}` : ''}${copy.status === 'partial' ? ' · incomplete' : ''}`}
              </p>
              {copy.notes.map((note) => (
                <p key={note} className="text-destructive">
                  {note}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {result.differences.length > 0 && (
        <ul
          className="divide-y divide-border border-border border-y"
          aria-label="Differing files"
        >
          {result.differences.map((file) => (
            <li key={file.path} className="py-2">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="min-w-0 break-all font-mono text-sm sm:text-xs">
                  {file.path}
                </span>
                <span className="text-muted-foreground text-sm sm:text-xs">
                  {areaLabels[file.area]}
                </span>
              </p>
              <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-sm tabular-nums sm:text-xs">
                {file.states.map((state, index) => (
                  <div key={result.copies[index].entryId} className="contents">
                    <dt className="font-medium">
                      {result.copies[index].label}
                    </dt>
                    <dd className="break-all text-muted-foreground">
                      {describeState(state)}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground">
        {result.identicalFiles} identical{' '}
        {result.identicalFiles === 1 ? 'file' : 'files'} not listed. Versions
        are numbered per file in copy order and don’t indicate which is newer or
        preferred. {result.notes.join(' ')}
      </p>
    </section>
  )
}

export function Finding({
  finding,
  report,
}: {
  finding: AuditFinding
  report: AuditReport
}) {
  const [comparison, setComparison] = useState<CompareResult | null>(null)
  // Remounts the copy action when new evidence changes the prompt.
  const [comparisons, setComparisons] = useState(0)
  const [comparing, setComparing] = useState(false)
  const [error, setError] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  const locations = finding.entryIds
    .map((id) => report.entries.find((entry) => entry.id === id))
    .filter((entry): entry is AuditEntry => !!entry)
  const sameFolder = new Set(locations.map((entry) => entry.folder)).size === 1
  const comparable = !sameFolder && locations.length <= 16
  const actionable = finding.kind !== 'shared'
  const resolution =
    finding.kind === 'conflict' || finding.kind === 'matching'
      ? nameResolution(finding, report.entries)
      : []
  const groups = new Map<string, AuditEntry[]>()
  for (const entry of locations) {
    const group = groups.get(entry.contentGroup) ?? []
    group.push(entry)
    groups.set(entry.contentGroup, group)
  }
  async function compare() {
    if (comparing) return
    const controller = new AbortController()
    requestRef.current = controller
    setComparing(true)
    setError('')
    try {
      const result = await compareSkillCopies(
        report.id,
        finding.entryIds,
        controller.signal,
      )
      if (!controller.signal.aborted) {
        setComparison(result)
        setComparisons((count) => count + 1)
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : 'The comparison could not finish. Try again.',
        )
    } finally {
      if (!controller.signal.aborted) setComparing(false)
    }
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
        <p className="max-w-[80ch] text-muted-foreground">
          {findingDescriptions[finding.kind]}
          {finding.kind === 'shared' &&
            !sameFolder &&
            ' The folders around it are separate, so supporting files can still differ.'}
        </p>
        {finding.kind === 'conflict' ? (
          [...groups].map(([group, members]) => (
            <div key={group} className="space-y-2">
              <h3 className="font-medium">
                Content group {group} · {members.length}{' '}
                {members.length === 1 ? 'location' : 'locations'}
              </h3>
              <ul
                className="space-y-3"
                aria-label={`Content group ${group} for ${finding.name}`}
              >
                {members.map((entry) => (
                  <Location key={entry.id} entry={entry} name={finding.name} />
                ))}
              </ul>
            </div>
          ))
        ) : (
          <ul
            className="space-y-3"
            aria-label={`Locations for ${finding.name}`}
          >
            {locations.map((entry) => (
              <Location key={entry.id} entry={entry} name={finding.name} />
            ))}
          </ul>
        )}
        {resolution.length > 0 && (
          <div className="space-y-1">
            <h3 className="font-medium">How tools treat this name</h3>
            <ul className="max-w-[80ch] space-y-1 text-muted-foreground">
              {resolution.map((item) => (
                <li key={item.harness}>
                  <span className="font-medium text-foreground">
                    {harnessNames[item.harness]}:
                  </span>{' '}
                  {item.note}
                </li>
              ))}
            </ul>
          </div>
        )}
        {comparison && <ComparePanel result={comparison} kind={finding.kind} />}
        {(comparable || actionable) && (
          <div className="flex flex-wrap items-center gap-2">
            {comparable && (
              <Button
                size="small"
                onClick={compare}
                disabled={comparing}
                focusableWhenDisabled
              >
                <GitCompareArrows aria-hidden="true" />
                <span aria-live="polite">
                  {comparing
                    ? 'Comparing…'
                    : comparison
                      ? 'Compare again'
                      : 'Compare copies'}
                </span>
              </Button>
            )}
            {actionable && (
              <CopyPrompt
                key={comparisons}
                prompt={() => findingPrompt(report, finding, comparison)}
              />
            )}
            {error && (
              <p role="alert" className="w-full text-destructive">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </details>
  )
}
